var panelTransitionTimer = null, panelTransitionId = 0;
function cancelPanelTransition() {
  if (panelTransitionTimer !== null) {
    window.clearTimeout(panelTransitionTimer);
    panelTransitionTimer = null;
  }
  panelTransitionId++;
  document.querySelectorAll('[role="tabpanel"].panel-leaving, [role="tabpanel"].panel-entering')
    .forEach(function (panel) {
      panel.classList.remove("panel-leaving", "panel-entering");
    });
}

function transitionPanels(update) {
  cancelPanelTransition();
  var reduceMotion = document.visibilityState === "hidden" ||
    (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  var current = document.querySelector('[role="tabpanel"]:not([hidden])');
  var transitionId = ++panelTransitionId;
  if (reduceMotion || !current) {
    if (current) current.classList.remove("panel-leaving", "panel-entering");
    update();
    return;
  }
  if (typeof document.startViewTransition === "function") {
    document.startViewTransition(update);
    return;
  }
  current.classList.remove("panel-leaving", "panel-entering");
  void current.offsetWidth;
  current.classList.add("panel-leaving");
  panelTransitionTimer = window.setTimeout(function () {
    panelTransitionTimer = null;
    current.classList.remove("panel-leaving");
    update();
    var next = document.querySelector('[role="tabpanel"]:not([hidden])');
    if (!next) return;
    next.classList.add("panel-entering");
    window.requestAnimationFrame(function () {
      window.requestAnimationFrame(function () {
        if (transitionId === panelTransitionId) next.classList.remove("panel-entering");
      });
    });
  }, 380);
}

(function () {
  var $ = function (id) { return document.getElementById(id); };
  var ZONES = [
    ["Recovery", 0.5, 0.59], ["Easy", 0.59, 0.74], ["Marathon", 0.75, 0.84],
    ["Threshold", 0.83, 0.88], ["Interval", 0.95, 1], ["Repetition", 1.05, 1.2]
  ];
  var DIST = [[3, "3 km"], [5, "5 km"], [10, "10 km"], [21, "21 km"], [42, "42 km"]];
  var SAVED_RESULTS_KEY = "cr_saved_race_results", MAX_SAVED_RESULTS = 10, latestResult = null;

  function mmss(t) {
    var m = Math.floor(t / 60), s = t % 60;
    return String(m).padStart(2, "0") + ":" + String(s).padStart(2, "0");
  }
  function hms(t) {
    t = Math.round(t);
    var h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
    return (h ? h + ":" + String(m).padStart(2, "0") : m) + ":" + String(s).padStart(2, "0");
  }
  function vdot(km, sec) {
    var min = sec / 60, v = km * 1000 / min;
    var cost = -4.6 + 0.182258 * v + 0.000104 * v * v;
    var adj = 0.8 + 0.1894393 * Math.exp(-0.012778 * min) + 0.2989558 * Math.exp(-0.1932605 * min);
    var r = cost / adj;
    return isFinite(r) && r > 0 ? r : null;
  }
  function secPerKm(vd, k) {
    var c = -4.6 - vd * k, a = 0.000104, b = 0.182258, d = b * b - 4 * a * c;
    if (d < 0) return null;
    var v = (-b + Math.sqrt(d)) / (2 * a);
    return v > 0 && isFinite(v) ? Math.round(60000 / v) : null;
  }
  function show(id, on) { $(id).hidden = !on; }
  function clearCalcErrors() {
    ["distanceError", "customError", "hoursError", "minutesError", "secondsError", "timeError"].forEach(function (id) {
      $(id).textContent = "";
      show(id, false);
    });
    ["distance", "custom", "h", "m", "s"].forEach(function (id) {
      $(id).removeAttribute("aria-invalid");
    });
  }
  function fail(msg, controlId, errorId) {
    var control = $(controlId), error = $(errorId);
    latestResult = null;
    control.setAttribute("aria-invalid", "true");
    error.textContent = msg;
    show(errorId, true);
    ["result", "splits", "preds", "zones"].forEach(function (i) { show(i, false); });
    control.focus();
  }
  function setResultStatus(text) {
    $("resultStatus").textContent = text;
    show("resultStatus", !!text);
  }
  function setSavedStatus(text) {
    $("savedStatus").textContent = text;
    show("savedStatus", !!text);
  }
  function isSavedResult(item) {
    return item && typeof item.id === "string" && typeof item.km === "number" &&
      isFinite(item.km) && item.km > 0 && typeof item.totalSeconds === "number" &&
      isFinite(item.totalSeconds) && item.totalSeconds > 0 && typeof item.savedAt === "number" &&
      isFinite(item.savedAt);
  }
  function loadSavedResults() {
    try {
      var raw = window.localStorage.getItem(SAVED_RESULTS_KEY);
      if (!raw) return [];
      var parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) throw new Error("Saved results must be a list.");
      var valid = parsed.filter(isSavedResult);
      if (valid.length !== parsed.length) setSavedStatus("Some saved results could not be loaded.");
      return valid.slice(0, MAX_SAVED_RESULTS);
    } catch (error) {
      setSavedStatus("Saved results could not be loaded. Check this browser's storage settings.");
      return [];
    }
  }
  var savedResults = loadSavedResults();
  function persistSavedResults(next) {
    try {
      window.localStorage.setItem(SAVED_RESULTS_KEY, JSON.stringify(next));
      savedResults = next;
      return true;
    } catch (error) {
      return false;
    }
  }
  function renderSavedResults() {
    var list = $("savedResultList");
    list.innerHTML = "";
    savedResults.forEach(function (record) {
      var item = document.createElement("li"), details = document.createElement("div");
      var distance = (+record.km.toFixed(2)) + " km";
      var pace = mmss(Math.round(record.totalSeconds / record.km));
      var estimate = vdot(record.km, record.totalSeconds);
      var summary = document.createElement("p"), date = document.createElement("p");
      var remove = document.createElement("button");
      item.className = "saved-result-item";
      summary.className = "saved-result-details";
      summary.textContent = distance + " · " + hms(record.totalSeconds) + " · " + pace + " min/km" +
        (estimate ? " · VDOT " + estimate.toFixed(1) : "");
      date.className = "saved-result-date";
      date.textContent = "Saved " + new Date(record.savedAt).toLocaleDateString();
      details.appendChild(summary);
      details.appendChild(date);
      remove.className = "saved-result-remove";
      remove.type = "button";
      remove.textContent = "Remove";
      remove.setAttribute("aria-label", "Remove saved result: " + distance + " in " + hms(record.totalSeconds));
      remove.addEventListener("click", function () {
        var next = savedResults.filter(function (saved) { return saved.id !== record.id; });
        if (!persistSavedResults(next)) {
          setSavedStatus("Could not remove this result. Check this browser's storage settings.");
          return;
        }
        renderSavedResults();
        setSavedStatus("Saved result removed.");
      });
      item.appendChild(details);
      item.appendChild(remove);
      list.appendChild(item);
    });
    show("savedResults", savedResults.length > 0);
  }
  renderSavedResults();
  function shareText(result) {
    var lines = [
      "Race pace estimate",
      "Distance: " + (+result.km.toFixed(2)) + " km",
      "Finish time: " + hms(result.totalSeconds),
      "Average pace: " + mmss(result.pace) + " min/km"
    ];
    if (result.vdot) lines.push("Estimated VDOT: " + result.vdot.toFixed(1));
    lines.push("Race predictions and training paces are estimates, not guarantees.");
    return lines.join("\n");
  }
  function showShareFallback(text) {
    var fallback = $("shareFallback");
    fallback.value = text;
    show("shareFallback", true);
    setResultStatus("Select and copy the result text to share it.");
    fallback.focus();
    fallback.select();
  }
  function renderSplits() {
    if (!latestResult) return;
    var distance = latestResult.km, targetSeconds = latestResult.totalSeconds;
    var negative = $("splitStrategy").value === "negative";
    var segmentCount = Math.ceil(distance), elapsed = 0, rows = $("splitRows");
    rows.innerHTML = "";
    $("splitSummary").textContent = (negative
      ? "Start slightly slower and gradually increase pace."
      : "Spread the target time evenly across the distance.") +
      " Splits add up to " + hms(targetSeconds) + " for " +
      (+distance.toFixed(2)) + " km.";
    for (var i = 0; i < segmentCount; i++) {
      var segmentDistance = Math.min(1, distance - i);
      var midpoint = (i + segmentDistance / 2) / distance;
      var paceFactor = negative ? 1 + 0.04 * (1 - 2 * midpoint) : 1;
      var exactSplit = targetSeconds * segmentDistance / distance * paceFactor;
      var splitSeconds = i === segmentCount - 1 ? targetSeconds - elapsed : Math.round(exactSplit);
      elapsed += splitSeconds;
      var endpoint = +Math.min(i + 1, distance).toFixed(2);
      var row = document.createElement("tr");
      var distanceCell = document.createElement("th");
      var splitCell = document.createElement("td");
      var cumulativeCell = document.createElement("td");
      distanceCell.scope = "row";
      distanceCell.textContent = endpoint + " km";
      splitCell.textContent = mmss(splitSeconds);
      cumulativeCell.textContent = hms(elapsed);
      row.appendChild(distanceCell);
      row.appendChild(splitCell);
      row.appendChild(cumulativeCell);
      rows.appendChild(row);
    }
  }
  $("splitStrategy").addEventListener("change", renderSplits);
  $("saveResult").addEventListener("click", function () {
    if (!latestResult) return;
    if (savedResults.some(function (saved) {
      return saved.km === latestResult.km && saved.totalSeconds === latestResult.totalSeconds;
    })) {
      setResultStatus("This result is already saved.");
      return;
    }
    var record = {
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 8),
      km: latestResult.km,
      totalSeconds: latestResult.totalSeconds,
      vdot: latestResult.vdot,
      savedAt: Date.now()
    };
    var next = [record].concat(savedResults).slice(0, MAX_SAVED_RESULTS);
    if (!persistSavedResults(next)) {
      setResultStatus("Could not save this result. Check this browser's storage settings.");
      return;
    }
    renderSavedResults();
    setResultStatus("Result saved on this device.");
  });
  $("shareResult").addEventListener("click", function () {
    if (!latestResult) return;
    var text = shareText(latestResult);
    if (typeof navigator.share === "function") {
      try {
        navigator.share({ title: "Race pace estimate", text: text }).then(function () {
          setResultStatus("Result shared.");
        }, function (error) {
          if (error && error.name === "AbortError") {
            setResultStatus("Sharing cancelled.");
            return;
          }
          showShareFallback(text);
        });
      } catch (error) {
        showShareFallback(text);
      }
      return;
    }
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      try {
        navigator.clipboard.writeText(text).then(function () {
          setResultStatus("Result copied. Paste it into a message to share.");
        }, function () {
          showShareFallback(text);
        });
      } catch (error) {
        showShareFallback(text);
      }
      return;
    }
    showShareFallback(text);
  });

  $("distance").addEventListener("change", function () {
    var c = this.value === "custom";
    show("customField", c);
    if (c) $("custom").focus();
  });


  $("form").addEventListener("submit", function (e) {
    e.preventDefault();
    if (hasUnsavedPlan()) {
      var calculatorForm = e.currentTarget;
      runWithPlanNavigation(function () { calculatorForm.requestSubmit(); });
      return;
    }
    clearCalcErrors();
    var sel = $("distance").value;
    var km = sel === "custom" ? parseFloat($("custom").value) : parseFloat(sel);
    if (!sel) return fail("Choose a race distance.", "distance", "distanceError");
    if (!(km >= 0.01 && km <= 200)) return fail("Enter a distance between 0.01 and 200 km.", "custom", "customError");
    var h = Number($("h").value || 0), m = Number($("m").value || 0), s = Number($("s").value || 0);
    if (!Number.isInteger(h) || h < 0) return fail("Enter a whole number of zero or more hours.", "h", "hoursError");
    if (!Number.isInteger(m) || m < 0) return fail("Enter a whole number of zero or more minutes.", "m", "minutesError");
    if (m > 59) return fail("Minutes must be between 0 and 59.", "m", "minutesError");
    if (!Number.isInteger(s) || s < 0) return fail("Enter a whole number of zero or more seconds.", "s", "secondsError");
    if (s > 59) return fail("Seconds must be between 0 and 59.", "s", "secondsError");
    var total = h * 3600 + m * 60 + s;
    if (total <= 0) return fail("Enter a finish time greater than zero.", "h", "timeError");

    var pace = Math.round(total / km);
    var vd = vdot(km, total);
    latestResult = { km: km, totalSeconds: total, pace: pace, vdot: vd };
    setResultStatus("");
    $("shareFallback").value = "";
    show("shareFallback", false);
    $("paceVal").textContent = mmss(pace);
    $("summary").textContent = (+km.toFixed(2)) + " km in " + hms(total) + ".";
    if (vd) {
      $("vdotVal").textContent = vd.toFixed(1);
      show("vdotResult", true);
    } else {
      show("vdotResult", false);
    }
    show("result", true);
    renderSplits();
    show("splits", true);

    var grid = $("predGrid"); grid.innerHTML = "";
    DIST.forEach(function (d) {
      var t = total * Math.pow(d[0] / km, 1.06);
      var cell = document.createElement("div");
      cell.className = "cell" + (d[0] === km ? " cur" : "");
      var h3 = document.createElement("h3"), p = document.createElement("p");
      h3.textContent = d[1] + (d[0] === km ? " · Target distance" : ""); p.textContent = hms(t);
      cell.appendChild(h3); cell.appendChild(p); grid.appendChild(cell);
    });
    show("preds", true);

    var zg = $("zoneGrid"); zg.innerHTML = "";
    last = vd ? { km: km, total: total, vd: vd } : null;
    /* sync the plan goal distance with the calculator choice (still changeable) */
    var pg = $("pGoal");
    if (sel === "custom") { pg.value = "custom"; show("pCustomField", true); $("pCustom").value = +km.toFixed(2); }
    else { pg.value = sel; show("pCustomField", false); $("pCustom").value = ""; }
    recommend();
    show("planOut", false);
    hidePlanDownloads();
    if (!vd) { show("zones", false); ready(); return; }
    ZONES.forEach(function (z) {
      var slow = secPerKm(vd, z[1]), fast = secPerKm(vd, z[2]);
      if (!slow || !fast) return;
      var cell = document.createElement("div"); cell.className = "cell";
      var h3 = document.createElement("h3"), p = document.createElement("p");
      h3.textContent = z[0]; p.textContent = mmss(slow) + " \u2013 " + mmss(fast);
      cell.appendChild(h3); cell.appendChild(p); zg.appendChild(cell);
    });
    show("zones", true);
    ready();
  });

  /* ---------- Training plan ---------- */
  var last = null, cur = null, planFileUrls = [], currentPlan = null, memberSaveEnabled = false;
  var currentPlanSaved = false, pendingPlanNavigation = null;
  function hasUnsavedPlan() {
    return !!(currentPlan && memberSaveEnabled && !currentPlanSaved);
  }
  function updateSaveButton() {
    var button = $("saveProgress");
    button.textContent = currentPlanSaved ? "Saved to my progress" : "Save to my progress";
    button.disabled = currentPlanSaved;
  }
  function saveCurrentPlan() {
    if (!currentPlan || !memberSaveEnabled) return false;
    var detail = { plan: currentPlan, saved: false };
    window.dispatchEvent(new CustomEvent("cr:save-progress", { detail: detail }));
    if (detail.saved) {
      currentPlanSaved = true;
      updateSaveButton();
      return true;
    }
    return false;
  }
  function runWithPlanNavigation(action) {
    if (!hasUnsavedPlan()) {
      action();
      return;
    }
    pendingPlanNavigation = action;
    $("planSaveDialogError").hidden = true;
    $("planSaveDialogError").textContent = "";
    $("planSaveDialog").showModal();
  }
  function finishPlanNavigation(discard) {
    if (discard) {
      currentPlan = null;
      currentPlanSaved = false;
      show("planOut", false);
      hidePlanDownloads();
    }
    var action = pendingPlanNavigation;
    pendingPlanNavigation = null;
    $("planSaveDialog").close();
    if (action) action();
  }
  function hidePlanDownloads() {
    currentPlan = null;
    currentPlanSaved = false;
    $("downloadOptions").hidden = true;
    ["downloadPlan", "downloadImage", "downloadWord"].forEach(function (id) {
      $(id).removeAttribute("href");
    });
    $("saveProgress").hidden = true;
    updateSaveButton();
    $("progressSaveStatus").textContent = "";
    $("progressSaveStatus").hidden = true;
    $("downloadImage").textContent = "Preparing image...";
    $("downloadImage").setAttribute("aria-disabled", "true");
    $("downloadErr").textContent = "";
    show("downloadErr", false);
    planFileUrls.forEach(function (url) { URL.revokeObjectURL(url); });
    planFileUrls = [];
  }
  window.addEventListener("cr:member-state", function (event) {
    memberSaveEnabled = !!(event.detail && event.detail.isMember);
    $("saveProgress").hidden = !memberSaveEnabled || !currentPlan;
  });
  window.addEventListener("cr:progress-saved", function (event) {
    $("progressSaveStatus").textContent = event.detail && event.detail.message || "Progress update could not be saved.";
    $("progressSaveStatus").hidden = false;
  });
  $("saveProgress").addEventListener("click", function () {
    saveCurrentPlan();
  });
  $("savePlanAndContinue").addEventListener("click", function () {
    if (!saveCurrentPlan()) {
      $("planSaveDialogError").textContent = $("progressSaveStatus").textContent || "Could not save your plan. Try again.";
      $("planSaveDialogError").hidden = false;
      return;
    }
    finishPlanNavigation(false);
  });
  $("leavePlanWithoutSaving").addEventListener("click", function () { finishPlanNavigation(true); });
  $("stayOnPlan").addEventListener("click", function () {
    pendingPlanNavigation = null;
    $("planSaveDialog").close();
    $("tabPlan").focus();
  });
  $("planSaveDialog").addEventListener("cancel", function () { pendingPlanNavigation = null; });
  window.addEventListener("cr:request-plan-navigation", function (event) {
    var action = event.detail && event.detail.continue;
    if (typeof action === "function") runWithPlanNavigation(action);
  });
  window.addEventListener("beforeunload", function (event) {
    if (!hasUnsavedPlan()) return;
    event.preventDefault();
    event.returnValue = "";
  });
  window.addEventListener("pagehide", function () {
    if (hasUnsavedPlan()) saveCurrentPlan();
  });
  function addDownload(id, blob, filename) {
    var url = URL.createObjectURL(blob);
    planFileUrls.push(url);
    var link = $(id);
    link.href = url;
    link.download = filename;
  }
  function planImage(text, title, done) {
    var canvas = document.createElement("canvas"), width = 1000, padding = 48, lineHeight = 22;
    canvas.width = width;
    var ctx = canvas.getContext("2d");
    if (!ctx || typeof canvas.toBlob !== "function") return done(null);
    ctx.font = "15px Arial";
    var lines = [];
    text.slice(title.length).replace(/^\s+/, "").split(/\r?\n/).forEach(function (line) {
      if (!line) { lines.push(""); return; }
      var current = "";
      line.split(/\s+/).forEach(function (word) {
        var candidate = current ? current + " " + word : word;
        if (current && ctx.measureText(candidate).width > width - padding * 2) {
          lines.push(current);
          current = word;
        } else current = candidate;
      });
      lines.push(current);
    });
    canvas.height = padding * 2 + 54 + lines.length * lineHeight;
    if (canvas.height > 16000) return done(null);
    ctx = canvas.getContext("2d");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#17232d";
    ctx.font = "bold 28px Arial";
    ctx.fillText(title, padding, padding + 30);
    ctx.font = "15px Arial";
    ctx.fillStyle = "#222";
    var y = padding + 62;
    lines.forEach(function (line) {
      if (line) ctx.fillText(line, padding, y);
      y += lineHeight;
    });
    canvas.toBlob(done, "image/png");
  }
  function rtfEscape(text) {
    return text.replace(/\r\n?/g, "\n")
      .replace(/[\\{}]/g, function (ch) { return "\\" + ch; })
      .replace(/[^\x20-\x7e\n\t]/g, function (ch) {
        var code = ch.charCodeAt(0);
        return "\\u" + (code > 32767 ? code - 65536 : code) + "?";
      })
      .replace(/\n/g, "\\par\n")
      .replace(/\t/g, "\\tab ");
  }
  function wordDocument(title, text) {
    var sections = ["PLAN OVERVIEW", "PLAN NOTE", "RACE TIME ESTIMATE", "WEEK-BY-WEEK PLAN", "TRAINING NOTES"];
    var body = text.split(/\r?\n/).map(function (line) {
      if (!line) return "\\par\n";
      if (line === title) return "\\fs36\\b " + rtfEscape(line) + "\\b0\\fs22\\par\n";
      if (sections.indexOf(line) > -1) return "\\par\\sb180\\fs26\\b " + rtfEscape(line) + "\\b0\\fs22\\par\n";
      if (/^Week \d+ - /.test(line)) return "\\par\\sb120\\fs24\\b " + rtfEscape(line) + "\\b0\\fs22\\par\n";
      if (/^  [^\s]/.test(line)) return "\\li240\\b " + rtfEscape(line.trim()) + "\\b0\\li0\\par\n";
      if (/^    /.test(line)) return "\\li480 " + rtfEscape(line.trim()) + "\\li0\\par\n";
      return rtfEscape(line) + "\\par\n";
    }).join("");
    return "{\\rtf1\\ansi\\deff0{\\fonttbl{\\f0 Arial;}}\\viewkind4\\uc1\\f0\\fs22 " + body + "}";
  }
  function view(v) {
    var views = { calc: "viewCalc", plan: "viewPlan", profile: "viewProfile" };
    var tabs = { calc: "tabCalc", plan: "tabPlan", profile: "tabProfile" };
    var heroContent = {
      calc: {
        title: "Race Pace Calculator",
        lead: "Turn any race result into your average pace, equivalent race times, training zones and a week-by-week plan."
      },
      plan: {
        title: "Training Plan Generator",
        lead: "Build a week-by-week running plan from your race time, goal distance and available training days."
      }
    };
    if (!views[v] || !tabs[v]) return;
    if (!$(views[v]).hidden) {
      cancelPanelTransition();
      return;
    }
    runWithPlanNavigation(function () {
      transitionPanels(function () {
        ["viewCalc", "viewPlan", "viewTeam", "viewProfile"].forEach(function (id) {
          $(id).hidden = id !== views[v];
        });
        ["tabCalc", "tabPlan", "tabTeam", "tabProfile"].forEach(function (id) {
          var selected = id === tabs[v];
          $(id).setAttribute("aria-selected", String(selected));
          $(id).tabIndex = selected ? 0 : -1;
        });
        document.body.classList.remove("team-view");
        document.body.classList.toggle("profile-view", v === "profile");
        if (heroContent[v]) {
          $("heroTitle").textContent = heroContent[v].title;
          $("heroLead").textContent = heroContent[v].lead;
        }
        window.scrollTo(0, 0);
      });
    });
  }
  function ready() {
    show("gate", false); show("planForm", true);
    var o = $("pBase").options[0];
    if (last) { o.disabled = false; $("pBase").value = "calc"; }
    else { o.disabled = true; $("pBase").value = "custom"; }
    toggleBase();
  }
  function toggleBase() {
    var c = $("pBase").value === "custom";
    show("pBaseCustom", c);
    $("pBaseNote").textContent = c
      ? (last ? "Enter a recent race or hard time-trial result to set your paces." : "Enter a recent race or hard time-trial result, or calculate your pace first to use it here.")
      : "Using " + fmt(last.km) + " in " + hms(last.total) + " (" + mmss(Math.round(last.total / last.km)) + " min/km) from your pace calculator.";
  }
  $("pBase").addEventListener("change", toggleBase);
  $("pbDist").addEventListener("change", function () { show("pbCustomField", this.value === "custom"); });
  $("tabCalc").addEventListener("click", function () { view("calc"); });
  $("tabPlan").addEventListener("click", function () { view("plan"); });
  $("tabProfile").addEventListener("click", function () { view("profile"); });
  $("toPlan").addEventListener("click", function () { view("plan"); });
  $("toCalc").addEventListener("click", function () { view("calc"); });
  $("downloadPdf").addEventListener("click", function () { window.print(); });
  var DAYS = [["monday", "Monday"], ["tuesday", "Tuesday"], ["wednesday", "Wednesday"], ["thursday", "Thursday"], ["friday", "Friday"], ["saturday", "Saturday"], ["sunday", "Sunday"]];
  var ORDER = {
    3: ["interval", "easy", "long"],
    4: ["easy", "interval", "recovery", "long"],
    5: ["easy", "interval", "recovery", "easy", "long"],
    6: ["recovery", "easy", "interval", "recovery", "easy", "long"]
  };
  DAYS.forEach(function (d) {
    var l = document.createElement("label"), i = document.createElement("input"), sp = document.createElement("span");
    i.type = "checkbox"; i.value = d[0]; sp.textContent = d[1];
    l.appendChild(i); l.appendChild(sp); $("pDays").appendChild(l);
  });
  $("pGoal").addEventListener("change", function () {
    var c = this.value === "custom"; show("pCustomField", c); if (c) $("pCustom").focus();
    recommend();
  });
  var userSelectedWeeks = false;
  $("pWeeks").addEventListener("change", function () { userSelectedWeeks = true; });
  $("pCustom").addEventListener("input", recommend);
  function recWeeks(km) { return guide(km)[0]; }
  function recommend() {
    var sel = $("pGoal").value, km = sel === "custom" ? parseFloat($("pCustom").value) : parseFloat(sel);
    var w = $("pWeeks"), hint = $("pRec");
    Array.prototype.forEach.call(w.options, function (o) { o.textContent = o.value + " weeks"; });
    if (!(km > 0)) { hint.textContent = ""; return; }
    if (km > 42) { hint.textContent = "Training plans support goal distances up to 42 km."; return; }
    var r = recWeeks(km);
    Array.prototype.forEach.call(w.options, function (o) { if (+o.value === r) o.textContent = o.value + " weeks (recommended)"; });
    if (!userSelectedWeeks) w.value = String(r);
    hint.textContent = "Recommended: " + r + " weeks for " + (+km.toFixed(2)) + " km, enough to build fitness and taper before race day. You can choose a different length.";
  }

  function guide(km) { return km <= 3 ? [4, 1] : km <= 5 ? [6, 1] : km <= 10 ? [8, 1] : km <= 21 ? [12, 2] : [16, 2]; }
  function zp(name) {
    var z = ZONES.filter(function (x) { return x[0] === name; })[0];
    var a = secPerKm(cur.vd, z[1]), b = secPerKm(cur.vd, z[2]);
    return a && b ? mmss(a) + "\u2013" + mmss(b) + " /km" : "your " + name.toLowerCase() + " pace";
  }
  function prog(w, T, km) {
    var tp = guide(km)[1], build = Math.max(0, T - tp);
    if (w > build) { var n = w - build; return { p: Math.max(0, 1 - n / (tp + 1)), taper: true, n: n, tp: tp, rec: false }; }
    var p = build > 1 ? (w - 1) / (build - 1) : 1, rec = w % 4 === 0 && w < build;
    if (rec) p = Math.max(0, p - 0.18);
    return { p: p, taper: false, n: 0, tp: tp, rec: rec };
  }
  function rm(x) { return Math.max(15, Math.round(x / 5) * 5); }
  function el(tag, cls, txt) { var e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }
  function fmt(km) { return +km.toFixed(2) + " km"; }

  function zmid(name, f) {
    var z = ZONES.filter(function (x) { return x[0] === name; })[0];
    var a = secPerKm(cur.vd, z[1]), b = secPerKm(cur.vd, z[2]);
    return a && b ? (a + b) / 2 : (cur.total / cur.km) * f;
  }
  function r1(x) { return Math.round(x * 10) / 10; }
  function kmTxt(x) { return x.toFixed(1) + " km"; }
  function wrapPlanText(text, width, indent) {
    var lines = [], prefix = indent || "", current = prefix;
    text.split(/\s+/).forEach(function (word) {
      var candidate = current.length > prefix.length ? current + " " + word : prefix + word;
      if (current.length > prefix.length && candidate.length > width) {
        lines.push(current);
        current = prefix + word;
      } else current = candidate;
    });
    if (current.length > prefix.length) lines.push(current);
    return lines;
  }
  function formatPlanText(out) {
    var title = out.querySelector("h2").textContent, lines = [title, new Array(title.length + 1).join("="), "", "PLAN OVERVIEW"];
    Array.prototype.forEach.call(out.querySelectorAll(".sumgrid .cell"), function (cell) {
      lines.push(cell.querySelector("h3").textContent + ": " + cell.querySelector("p").textContent);
    });
    var days = Array.prototype.map.call(out.querySelectorAll(".chips2 span"), function (day) { return day.textContent; });
    lines.push("Running days: " + days.join(", "));
    Array.prototype.forEach.call(out.children, function (child) {
      if (child.classList.contains("note") && child !== out.lastElementChild) {
        lines.push("", "PLAN NOTE");
        lines.push.apply(lines, wrapPlanText(child.textContent, 88, ""));
      }
    });
    var prediction = out.querySelector(".pred");
    if (prediction) {
      lines.push("", "RACE TIME ESTIMATE");
      Array.prototype.forEach.call(prediction.querySelectorAll(".pcol"), function (column) {
        lines.push(column.querySelector(".label").textContent + ": " + column.querySelector(".big").textContent);
      });
      var estimateNote = prediction.querySelector(".note");
      if (estimateNote) lines.push.apply(lines, wrapPlanText(estimateNote.textContent, 88, ""));
    }
    lines.push("", "WEEK-BY-WEEK PLAN");
    Array.prototype.forEach.call(out.querySelectorAll(".wk"), function (week) {
      var heading = week.querySelector(".wk-h h3").textContent;
      var status = week.querySelector(".wk-r span").textContent;
      var total = week.querySelector(".tot").textContent;
      lines.push("", heading + " - " + status + " - Total " + total);
      Array.prototype.forEach.call(week.querySelectorAll(".row"), function (row) {
        var day = row.querySelector(".dy").childNodes[0].textContent.trim();
        var distance = row.querySelector(".rk").textContent;
        lines.push("  " + day + " - " + row.querySelector(".nm").textContent + " (" + distance + ")");
        lines.push.apply(lines, wrapPlanText(row.querySelector(".ds").textContent, 88, "    "));
        lines.push("");
      });
    });
    if (out.lastElementChild && out.lastElementChild.classList.contains("note")) {
      lines.push("", "TRAINING NOTES");
      lines.push.apply(lines, wrapPlanText(out.lastElementChild.textContent, 88, ""));
    }
    return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
  }

  function sessions(km, w, T) {
    var q = prog(w, T, km), only = T <= q.tp;
    var vf = q.taper ? (q.n >= q.tp ? 0.65 : 0.8) : 1;
    var E = zp("Easy"), R = zp("Recovery"), I = zp("Interval"), M = zp("Marathon"), Rp = zp("Repetition");
    var pE = zmid("Easy", 1.25) / 60, pR = zmid("Recovery", 1.4) / 60, pI = zmid("Interval", 0.95) / 60; /* minutes per km */
    /* easy run: time based, converted to distance with your Easy pace */
    var easyMin = rm((25 + Math.min(km, 42) / 42 * 15 + q.p * 15) * vf);
    var easyKm = r1(easyMin / pE);
    /* long run: distance based, grows toward a goal-specific peak (capped at 3 hours) */
    var peak = Math.min(km <= 3 ? 6 : km <= 5 ? 8 : km <= 10 ? 14 : km <= 21 ? 20 : 32, 180 / pE);
    var start = Math.max(3, peak * 0.55);
    var longKm = only ? easyKm : r1(Math.max(3, (start + (peak - start) * q.p) * vf));
    var longMin = Math.max(15, Math.round(longKm * pE / 5) * 5);
    /* interval session: warm-up + reps + jog recoveries + cool-down */
    var wm = only ? 1 : q.taper ? 2 : km >= 21 ? 5 : km >= 10 ? 4 : 3;
    var reps = only ? 2 : q.taper ? (q.n >= q.tp ? 2 : 3) : q.rec ? 3 : Math.min(6, 4 + Math.floor(q.p * 3));
    var rec = only ? 1 : 2, wu = 10, cd = 10;
    var intKm = r1((wu + cd) / pE + (reps * wm) / pI + ((reps - 1) * rec) / pR);
    /* recovery run */
    var recMin = Math.max(15, rm((20 + q.p * 10) * (q.taper ? 0.85 : 1)));
    var recKm = r1(recMin / pR);
    var longTxt = only
      ? "A short easy run: about " + kmTxt(longKm) + " (around " + longMin + " minutes) at Easy pace (" + E + "). No long run is needed this close to race day."
      : "About " + kmTxt(longKm) + " (around " + longMin + " minutes) at Easy pace (" + E + "). Slow down or take a short walk break if you need one.";
    if (km >= 21 && w % 3 === 0 && !q.rec && !q.taper) longTxt += " If you feel comfortable, finish with 10 minutes around Marathon pace (" + M + ").";
    var intTxt = (q.taper || only ? "Warm" : "Warm") + " up for " + wu + " minutes at Easy pace (" + E + "). Run " + reps + " \u00d7 " + wm + " minute" + (wm > 1 ? "s" : "") + " at Interval pace (" + I + "), with " + rec + " minute" + (rec > 1 ? "s" : "") + " of very easy Recovery pace (" + R + ") between efforts. Cool down for " + cd + " minutes at Easy pace. Total about " + kmTxt(intKm) + "." + (q.taper || only ? " Keep it light and skip the faster running if you feel tired." : "");
    return {
      status: q.taper ? "Taper week " + q.n + " of " + q.tp : q.rec ? "Lighter week" : "Build steadily",
      interval: { n: only || q.taper ? "Light interval tune-up" : "Interval session", d: intTxt, km: intKm },
      long: { n: only ? "Short easy run" : "Long easy run", d: longTxt, km: longKm },
      recovery: { n: "Recovery run", d: recMin + " gentle minutes (about " + kmTxt(recKm) + ") at Recovery pace (" + R + "). You should be able to talk easily; skip this run if you feel tired.", km: recKm },
      easy: { n: "Easy run", d: "About " + kmTxt(easyKm) + " (around " + easyMin + " minutes) at Easy pace (" + E + "). Keep the effort relaxed and conversational." + (w % 2 === 0 ? " Finish with 4 relaxed 20-second strides near Repetition pace (" + Rp + "), with easy walking or jogging between." : ""), km: easyKm }
    };
  }

  function prediction(km, T) {
    var g = guide(km), est = cur.total * Math.pow(km / cur.km, 1.06);
    var tp = Math.min(Math.max(0, T - g[1]) / Math.max(1, g[0] - g[1]), 1.5);
    var box = el("div", "pred"), cols = el("div", "pcols");
    var c1 = el("div", "pcol"), c2 = el("div", "pcol");
    c1.appendChild(el("p", "label", (cur.km === km ? "Current " : "Estimated current ") + fmt(km) + " time"));
    c1.appendChild(el("p", "big", hms(est)));
    c2.appendChild(el("p", "label", "Possible after " + T + " weeks"));
    cols.appendChild(c1); cols.appendChild(c2); box.appendChild(cols);
    if (tp === 0) {
      c2.appendChild(el("p", "big", "Not enough time"));
      box.appendChild(el("p", "note", "This plan has no build weeks before the race. It can help you stay prepared, but there is too little time to estimate a faster finish."));
      return box;
    }
    var lo = 0.02 * tp, hi = Math.min(0.09, 0.06 * tp);
    c2.appendChild(el("p", "big", hms(est * (1 - hi)) + "\u2013" + hms(est * (1 - lo))));
    box.appendChild(el("p", "note", "Simple estimate: roughly " + Math.round(lo * 100) + "\u2013" + Math.round(hi * 100) + "% faster if you complete the plan and recover well." + (cur.km === km ? "" : " The starting time is estimated from your " + fmt(cur.km) + " result.") + " This is not a personalized prediction or a promise; training history, consistency, health, course, and weather all affect your result."));
    return box;
  }

  $("planForm").addEventListener("submit", function (e) {
    e.preventDefault();
    if (hasUnsavedPlan()) {
      var planForm = e.currentTarget;
      runWithPlanNavigation(function () { planForm.requestSubmit(); });
      return;
    }
    var err = function (m) {
      $("pErr").textContent = m; show("pErr", true); show("planOut", false); hidePlanDownloads();
    };
    show("pErr", false);
    var base = null;
    if ($("pBase").value === "calc" && last) base = last;
    else {
      var bsel = $("pbDist").value, bkm = bsel === "custom" ? parseFloat($("pbCustom").value) : parseFloat(bsel);
      var bh = Number($("pbH").value || 0), bm = Number($("pbM").value || 0), bs = Number($("pbS").value || 0);
      if (!Number.isFinite(bkm) || bkm <= 0 || bkm > 200) return err("Enter a race distance between 0.01 and 200 km.");
      if (![bh, bm, bs].every(Number.isInteger) || bh < 0 || bm < 0 || bs < 0 || bm > 59 || bs > 59) return err("Enter whole hours, minutes, and seconds; minutes and seconds must be between 0 and 59.");
      var bt = bh * 3600 + bm * 60 + bs;
      if (bt <= 0) return err("Enter a finish time greater than zero.");
      var bvd = vdot(bkm, bt);
      if (!bvd) return err("That time could not be used. Check the distance and time.");
      base = { km: bkm, total: bt, vd: bvd };
    }
    cur = base;
    var sel = $("pGoal").value;
    var km = sel === "custom" ? parseFloat($("pCustom").value) : parseFloat(sel);
    if (!sel) return err("Choose a goal race distance.");
    if (!Number.isFinite(km) || km <= 0 || km > 42) return err("Training plans support goal distances from 0.01 to 42 km.");
    var picked = Array.prototype.slice.call($("pDays").querySelectorAll("input:checked")).map(function (i) { return i.value; });
    if (picked.length < 3 || picked.length > 6) return err("Choose 3 to 6 days to run.");
    var T = parseInt($("pWeeks").value, 10), g = guide(km);
    var days = DAYS.filter(function (d) { return picked.indexOf(d[0]) > -1; });
    var out = $("planOut"); out.innerHTML = "";
    out.appendChild(el("h2", "", T + "-week plan for " + fmt(km)));
    var wkS = [], wkT = [];
    for (var q0 = 1; q0 <= T; q0++) {
      var s0 = sessions(km, q0, T); wkS.push(s0);
      wkT.push(r1(days.reduce(function (a, d, i) { return a + s0[ORDER[days.length][i]].km; }, 0)));
    }
    var totKm = r1(wkT.reduce(function (a, b) { return a + b; }, 0)), peakKm = Math.max.apply(null, wkT);
    var sg = el("div", "sumgrid");
    [["Goal", fmt(km)], ["Plan length", T + " weeks"], ["Runs per week", String(days.length)], ["Total distance", kmTxt(totKm)], ["Peak week", kmTxt(peakKm)], ["Based on", fmt(cur.km) + " in " + hms(cur.total)]].forEach(function (x) {
      var c = el("div", "cell"); c.appendChild(el("h3", "", x[0])); c.appendChild(el("p", "", x[1])); sg.appendChild(c);
    });
    out.appendChild(sg);
    var ch = el("div", "chips2");
    days.forEach(function (d) { ch.appendChild(el("span", "", d[1].slice(0, 3))); });
    out.appendChild(ch);
    if (T < g[0]) out.appendChild(el("p", "note", "For " + fmt(km) + ", about " + g[0] + " weeks is a more typical build. A shorter plan works best if you already run regularly."));
    out.appendChild(prediction(km, T));
    var lg = el("div", "legend");
    [["l-easy", "Easy run"], ["l-interval", "Intervals"], ["l-long", "Long run"], ["l-recovery", "Recovery"]].forEach(function (x) {
      var sp = el("span"); sp.appendChild(el("i", x[0])); sp.appendChild(document.createTextNode(x[1])); lg.appendChild(sp);
    });
    out.appendChild(lg);
    var progressWeeks = [];
    for (var w = 1; w <= T; w++) {
      var s = wkS[w - 1], wk = el("article", "wk"), hd = el("div", "wk-h"), rt = el("div", "wk-r");
      var progressWeek = { number: w, status: s.status, totalKm: wkT[w - 1], workouts: [] };
      hd.appendChild(el("h3", "", "Week " + w));
      rt.appendChild(el("span", "", s.status)); rt.appendChild(el("span", "tot", "\u2248 " + kmTxt(wkT[w - 1])));
      hd.appendChild(rt); wk.appendChild(hd);
      days.forEach(function (d, i) {
        var type = ORDER[days.length][i], t = s[type], r = el("div", "row t-" + type), b = el("div"), dy = el("div", "dy");
        progressWeek.workouts.push({ day: d[1], name: t.n, distanceKm: t.km, done: false, completedAt: null });
        dy.appendChild(document.createTextNode(d[1])); dy.appendChild(el("span", "rk", kmTxt(t.km)));
        r.appendChild(dy);
        b.appendChild(el("p", "nm", t.n)); b.appendChild(el("p", "ds", t.d)); r.appendChild(b); wk.appendChild(r);
      });
      progressWeeks.push(progressWeek);
      out.appendChild(wk);
    }
    out.appendChild(el("p", "note", "Distances are estimates worked out from your training paces and rounded to 0.1 km; effort matters more than the exact number. Adjust sessions for hills, heat, fatigue, and how you feel. If anything hurts, rest and see a professional."));
    show("planOut", true);
    hidePlanDownloads();
    var text = formatPlanText(out);
    var stem = T + "-week-training-plan-" + parseFloat(km.toFixed(2)).toString().replace(".", "-") + "-km";
    var title = out.querySelector("h2").textContent;
    currentPlan = { title: title, goalDistance: fmt(km), baseRace: fmt(cur.km) + " in " + hms(cur.total), createdAt: Date.now(), weeks: progressWeeks };
    updateSaveButton();
    addDownload("downloadPlan", new Blob([text], { type: "text/plain;charset=utf-8" }), stem + ".txt");
    addDownload("downloadWord", new Blob([wordDocument(title, text)], { type: "application/rtf;charset=utf-8" }), stem + ".rtf");
    $("downloadImage").download = stem + ".png";
    $("downloadOptions").hidden = false;
    $("saveProgress").hidden = !memberSaveEnabled;
    planImage(text, title, function (blob) {
      if (!blob) {
        $("downloadImage").textContent = "Image unavailable";
        $("downloadErr").textContent = "Could not create the PNG image. Try the text, Word, or PDF option instead.";
        show("downloadErr", true);
        return;
      }
      addDownload("downloadImage", blob, stem + ".png");
      $("downloadImage").textContent = "Image (.png)";
      $("downloadImage").removeAttribute("aria-disabled");
    });
    out.scrollIntoView({ behavior: "smooth", block: "start" });
  });
  ready();
})();

(function () {
  var $ = function (i) { return document.getElementById(i); };
  function el(t, c, x) { var e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; }
  function installPasswordToggles() {
    var eyeIcon = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7Z"></path><circle cx="12" cy="12" r="3"></circle></svg>';
    var eyeOffIcon = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M3 3l18 18"></path><path d="M10.6 5.2A10.8 10.8 0 0 1 12 5c6.4 0 10 7 10 7a15.7 15.7 0 0 1-3.1 3.9M6.2 6.2C3.5 8 2 12 2 12s3.6 7 10 7a10.5 10.5 0 0 0 3-.4"></path><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"></path></svg>';
    Array.prototype.forEach.call(document.querySelectorAll('input[type="password"]'), function (input) {
      var label = input.labels && input.labels.length ? input.labels[0].textContent.trim() : input.getAttribute("aria-label") || "password";
      var wrapper = el("div", "password-wrap"), button = el("button", "password-toggle");
      input.parentNode.insertBefore(wrapper, input);
      wrapper.appendChild(input);
      button.type = "button";
      button.setAttribute("aria-label", "Show " + label);
      button.setAttribute("aria-pressed", "false");
      button.setAttribute("aria-controls", input.id);
      button.innerHTML = eyeIcon;
      button.addEventListener("click", function () {
        var showing = input.type === "password";
        input.type = showing ? "text" : "password";
        button.setAttribute("aria-label", (showing ? "Hide " : "Show ") + label);
        button.setAttribute("aria-pressed", String(showing));
        button.innerHTML = showing ? eyeOffIcon : eyeIcon;
      });
      wrapper.appendChild(button);
    });
  }
  installPasswordToggles();
  function capitalizeFirstLetter(input) {
    var value = input.value;
    if (!value) return;
    var capitalized = value.charAt(0).toUpperCase() + value.slice(1);
    if (capitalized === value) return;
    var start = input.selectionStart, end = input.selectionEnd;
    input.value = capitalized;
    if (start !== null && end !== null) input.setSelectionRange(start, end);
  }
  Array.prototype.forEach.call(document.querySelectorAll('input[autocomplete="username"], input[autocomplete="given-name"], input[autocomplete="family-name"]'), function (input) {
    input.addEventListener("input", function () { capitalizeFirstLetter(input); });
  });
  function load(k, d) { try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }
  function save(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } }
  var users = load("cr_users", []), members = load("cr_members", []), progressRecords = load("cr_progress", []), raceEvents = load("cr_events", []), me = null, editId = null, photo = "", mode = "in", fails = 0, lockUntil = 0, guestView = false, passwordResetAccount = null;
  var presenceKey = "", presenceOwner = "";
  if (!Array.isArray(progressRecords)) progressRecords = [];
  if (!Array.isArray(raceEvents)) raceEvents = [];
  var roleMigrationError = "", demotedLegacyAdmin = false;
  users.forEach(function (u) {
    if (u.role === "admin" && u.separateAdmin !== true) { u.role = "member"; demotedLegacyAdmin = true; }
  });
  if (demotedLegacyAdmin && !save("cr_users", users)) roleMigrationError = "Could not update saved account roles on this device.";
  try { me = sessionStorage.getItem("cr_me"); } catch (e) { }
  var enc = new TextEncoder();
  function b64(b) { return btoa(String.fromCharCode.apply(null, new Uint8Array(b))); }
  function salt() { var a = new Uint8Array(16); crypto.getRandomValues(a); return b64(a); }
  function hash(txt, s) {
    return crypto.subtle.importKey("raw", enc.encode(txt), "PBKDF2", false, ["deriveBits"]).then(function (k) {
      return crypto.subtle.deriveBits({ name: "PBKDF2", salt: enc.encode(s), iterations: 100000, hash: "SHA-256" }, k, 256);
    }).then(b64);
  }
  function who() { return users.filter(function (u) { return u.u === me; })[0] || null; }
  function isAdmin(u) { return !!u && u.role === "admin" && u.separateAdmin === true; }
  function hasAdmin() { return users.some(isAdmin); }
  function presencePrefix(owner) { return "cr_presence_" + encodeURIComponent(owner) + "_"; }
  function removePresence() {
    var key = presenceKey;
    presenceKey = "";
    presenceOwner = "";
    if (key) {
      try { localStorage.removeItem(key); } catch (e) { }
    }
  }
  function isActiveNow(owner) {
    var prefix = presencePrefix(owner), now = Date.now();
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var key = localStorage.key(i);
        if (!key || key.indexOf(prefix) !== 0) continue;
        var lastSeen = Number(localStorage.getItem(key));
        if (Number.isFinite(lastSeen) && lastSeen > 0 && now - lastSeen >= 0 && now - lastSeen < 30000) return true;
        localStorage.removeItem(key);
        i--;
      }
    } catch (e) {
      return false;
    }
    return false;
  }
  function syncTeamPresenceIndicators() {
    Array.prototype.forEach.call(document.querySelectorAll("#tmGrid .tm[data-owner]"), function (card) {
      var active = isActiveNow(card.dataset.owner);
      card.classList.toggle("is-active", active);
      var status = card.querySelector(".tm-active-status");
      if (status) status.hidden = !active;
    });
    var onlineList = $("adminOnlineUsers"), onlineCount = $("adminOnlineCount");
    if (!onlineList || !onlineCount) return;
    var onlineAccounts = users.filter(function (account) {
      return !isAdmin(account) && isActiveNow(account.u);
    });
    onlineList.innerHTML = "";
    onlineCount.textContent = onlineAccounts.length + " online";
    if (!onlineAccounts.length) {
      onlineList.appendChild(el("p", "admin-online-empty", "No teammates are online in this browser right now."));
      return;
    }
    onlineAccounts.forEach(function (account) {
      var profile = memberFor(account.u), chip = el("span", "admin-online-member");
      chip.appendChild(el("span", "admin-online-dot"));
      chip.appendChild(el("span", "", profile && profile.name || account.display || account.u));
      if (profile && profile.role) chip.appendChild(el("small", "admin-online-role", profile.role));
      onlineList.appendChild(chip);
    });
  }
  function updatePresence() {
    var account = who();
    if (!account || isAdmin(account) || document.visibilityState === "hidden") {
      removePresence();
      syncTeamPresenceIndicators();
      return;
    }
    if (presenceOwner !== account.u) removePresence();
    if (!presenceKey) {
      presenceOwner = account.u;
      presenceKey = presencePrefix(account.u) + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    }
    try {
      localStorage.setItem(presenceKey, String(Date.now()));
    } catch (e) {
      removePresence();
    }
    syncTeamPresenceIndicators();
  }
  window.setInterval(updatePresence, 10000);
  document.addEventListener("visibilitychange", updatePresence);
  window.addEventListener("pagehide", removePresence);
  window.addEventListener("pageshow", updatePresence);
  window.addEventListener("storage", function (event) {
    if (!event.key || event.key.indexOf("cr_presence_") === 0) syncTeamPresenceIndicators();
  });
  function hasPendingCoachRequest(account) {
    return account && account.requestedRole === "coach" && account.approvalStatus === "pending";
  }
  function accountAccessLabel(account) {
    if (isAdmin(account)) return "Admin";
    if (account.role === "coach") return "Coach";
    if (hasPendingCoachRequest(account)) return "Member · Coach approval pending";
    if (account.requestedRole === "coach" && account.approvalStatus === "rejected") return "Member · Coach request denied";
    return "Member";
  }
  function can(m) { var u = who(); return !!u && (u.role === "admin" || m.owner === u.u); }
  function memberFor(owner) { return members.filter(function (member) { return member.owner === owner; })[0] || null; }
  function progressFor(owner) { return progressRecords.filter(function (record) { return record.owner === owner; })[0] || null; }
  function raceTimeLabel(seconds) {
    var hours = Math.floor(seconds / 3600), minutes = Math.floor(seconds % 3600 / 60), remaining = seconds % 60;
    return hours
      ? hours + ":" + String(minutes).padStart(2, "0") + ":" + String(remaining).padStart(2, "0")
      : minutes + ":" + String(remaining).padStart(2, "0");
  }
  function localDateValue(date) {
    return date.getFullYear() + "-" + String(date.getMonth() + 1).padStart(2, "0") + "-" + String(date.getDate()).padStart(2, "0");
  }
  function isValidDateValue(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    var parts = value.split("-").map(Number), date = new Date(parts[0], parts[1] - 1, parts[2]);
    return date.getFullYear() === parts[0] && date.getMonth() === parts[1] - 1 && date.getDate() === parts[2];
  }
  function isValidRaceGoal(goal) {
    var distanceKm = goal && Number(goal.distanceKm);
    return !!goal && typeof goal.name === "string" && !!goal.name.trim() &&
      isValidDateValue(goal.date) && Number.isFinite(distanceKm) &&
      distanceKm >= 0.01 && distanceKm <= 200;
  }
  function renderRaceEvents(account) {
    var list = $("raceEventsList"), entries = raceEvents.filter(function (record) { return record.owner === account.u; });
    list.innerHTML = "";
    entries.sort(function (a, b) { return b.eventDate.localeCompare(a.eventDate) || b.createdAt - a.createdAt; });
    $("raceEventsEmpty").hidden = entries.length > 0;
    entries.forEach(function (record) {
      var item = el("article", "race-event-item");
      var heading = el("div", "race-event-heading");
      var details = el("div", "race-event-copy");
      details.appendChild(el("strong", "", record.name));
      var date = new Date(record.eventDate + "T00:00:00");
      var eventDate = el("time", "race-event-date", isNaN(date.getTime()) ? record.eventDate : date.toLocaleDateString());
      eventDate.dateTime = record.eventDate;
      details.appendChild(eventDate);
      heading.appendChild(details);

      var remove = el("button", "race-event-remove", "Remove");
      remove.type = "button";
      remove.dataset.eventId = record.id;
      remove.setAttribute("aria-label", "Remove " + record.name + " result");
      heading.appendChild(remove);
      item.appendChild(heading);

      var distance = Number(record.distanceKm);
      var distanceLabel = Number.isFinite(distance) ? distance.toFixed(2).replace(/\.?0+$/, "") : "—";
      var stats = el("div", "race-event-stats");
      var distanceStat = el("div", "race-event-stat");
      distanceStat.appendChild(el("span", "", "Distance"));
      distanceStat.appendChild(el("strong", "", distanceLabel + " km"));
      var timeStat = el("div", "race-event-stat");
      timeStat.appendChild(el("span", "", "Finish time"));
      timeStat.appendChild(el("strong", "", raceTimeLabel(Number(record.timeSeconds))));
      stats.appendChild(distanceStat);
      stats.appendChild(timeStat);
      item.appendChild(stats);
      list.appendChild(item);
    });
  }
  function ensureMemberProfile(account) {
    if (!account || isAdmin(account) || members.some(function (member) { return member.owner === account.u; })) return true;
    var createdAt = Date.now();
    members.push({
      id: createdAt.toString(36), owner: account.u, name: account.display || account.u,
      role: "", bio: "", photo: "", createdAt: createdAt
    });
    if (!save("cr_members", members)) { members.pop(); return false; }
    return true;
  }
  function renderAccountOverview(member, plan, completed, total, nextWorkout, recent) {
    var goal = member.goalRace;
    var hasGoal = isValidRaceGoal(goal);
    $("overviewRaceName").textContent = hasGoal ? goal.name : "No race goal yet";
    $("goalRaceSummary").textContent = hasGoal ? "Edit race goal" : "Set a race goal";
    $("removeRaceGoal").hidden = !hasGoal;
    if (hasGoal) {
      var raceDate = new Date(goal.date + "T00:00:00"), today = new Date();
      today.setHours(0, 0, 0, 0);
      var daysUntil = Math.round((raceDate.getTime() - today.getTime()) / 86400000);
      var distanceLabel = Number(goal.distanceKm).toFixed(2).replace(/\.?0+$/, "") + " km";
      var details = [raceDate.toLocaleDateString(), distanceLabel];
      if (Number(goal.goalSeconds) > 0) details.push("Goal " + raceTimeLabel(Number(goal.goalSeconds)));
      details.push(daysUntil < 0 ? "Date passed" : daysUntil === 0 ? "Today" : daysUntil === 1 ? "Tomorrow" : daysUntil + " days to go");
      $("overviewRaceDetails").textContent = details.join(" · ");
    } else {
      $("overviewRaceDetails").textContent = "Add a race goal to see it here.";
    }
    $("goalRaceName").value = hasGoal ? goal.name : "";
    $("goalRaceDate").value = hasGoal ? goal.date : "";
    $("goalRaceDistance").value = hasGoal ? String(goal.distanceKm) : "";
    var goalSeconds = hasGoal && Number(goal.goalSeconds) > 0 ? Number(goal.goalSeconds) : 0;
    $("goalRaceHours").value = goalSeconds ? String(Math.floor(goalSeconds / 3600)) : "";
    $("goalRaceMinutes").value = goalSeconds ? String(Math.floor(goalSeconds % 3600 / 60)) : "";
    $("goalRaceSeconds").value = goalSeconds ? String(goalSeconds % 60) : "";

    var hasPlan = !!plan && total > 0;
    var percent = hasPlan ? Math.round(completed / total * 100) : 0;
    $("overviewPlanName").textContent = hasPlan ? plan.title || "Training plan" : "No plan saved";
    $("overviewPlanSummary").textContent = hasPlan
      ? completed + " of " + total + " sessions complete (" + percent + "%)."
      : "Build a plan to track your training here.";
    $("overviewPlanProgress").hidden = !hasPlan;
    $("overviewPlanProgress").setAttribute("aria-valuenow", String(percent));
    $("overviewPlanMeter").style.width = percent + "%";
    $("overviewNextWorkout").hidden = !hasPlan || !nextWorkout;
    $("overviewNextWorkout").textContent = nextWorkout
      ? "Next: Week " + nextWorkout.week + " · " + nextWorkout.day + " — " + nextWorkout.name
      : hasPlan ? "All planned workouts are complete." : "";
    $("overviewPlanAction").textContent = hasPlan ? "View workout checklist" : "Build a plan";
    $("overviewPlanAction").dataset.action = hasPlan ? "progress" : "build";

    var recentList = $("overviewRecentList");
    recentList.innerHTML = "";
    recent.sort(function (a, b) { return b.completedAt - a.completedAt; }).slice(0, 3).forEach(function (item) {
      var row = el("li");
      var workout = "Week " + item.week + " · " + item.day + " · " + item.name;
      var detail = Number.isFinite(Number(item.distanceKm)) && Number(item.distanceKm) > 0
        ? Number(item.distanceKm).toFixed(1) + " km · " : "";
      detail += dateLabel(item.completedAt);
      row.appendChild(el("strong", "", workout));
      row.appendChild(el("small", "", detail));
      recentList.appendChild(row);
    });
    $("overviewRecentEmpty").hidden = recentList.childElementCount > 0;
  }
  function renderMemberDashboard(account) {
    var member = account && !isAdmin(account) ? memberFor(account.u) : null;
    $("memberDashboard").hidden = !member;
    $("editMyProfile").hidden = !member;
    if (!member) return;

    var displayName = member.name || account.display || account.u;
    $("memberName").textContent = displayName;
    $("editMyProfile").setAttribute("aria-label", "Edit profile for " + displayName);
    var avatar = $("memberAvatar");
    avatar.innerHTML = "";
    if (member.photo) {
      var image = el("img", "", "");
      image.src = member.photo; image.alt = "";
      avatar.appendChild(image);
    } else avatar.textContent = initials(displayName);
    renderRaceEvents(account);

    var record = progressFor(account.u), plan = record && record.plan;
    var weeks = plan && Array.isArray(plan.weeks) ? plan.weeks : [];
    var completed = 0, total = 0, firstIncompleteWeek = -1, nextWorkout = null, recent = [];
    weeks.forEach(function (week, weekIndex) {
      var workouts = Array.isArray(week.workouts) ? week.workouts : [];
      workouts.forEach(function (workout) {
        total++;
        if (workout.done) {
          completed++;
          recent.push({
            week: week.number || weekIndex + 1,
            day: workout.day || "Workout",
            name: workout.name || "Training session",
            distanceKm: workout.distanceKm,
            completedAt: Number(workout.completedAt) || 0
          });
        } else {
          if (firstIncompleteWeek === -1) firstIncompleteWeek = weekIndex;
          if (!nextWorkout) nextWorkout = {
            week: week.number || weekIndex + 1,
            day: workout.day || "Workout",
            name: workout.name || "Training session"
          };
        }
      });
    });
    renderAccountOverview(member, plan, completed, total, nextWorkout, recent);
    var list = $("memberProgressList");
    list.innerHTML = "";
    $("memberProgressErr").hidden = true;
    $("memberPlanTitle").hidden = !plan || !weeks.length;
    $("memberProgressTrack").hidden = !weeks.length;
    if (!weeks.length) {
      $("memberPlanTitle").textContent = "";
      $("memberProgressSummary").textContent = "No saved training plan yet.";
      $("memberProgressMeter").style.width = "0%";
      return;
    }

    $("memberPlanTitle").textContent = (plan.title || "Saved training plan") + (plan.baseRace ? " · Based on " + plan.baseRace : "");
    var percent = total ? Math.round(completed / total * 100) : 0;
    $("memberProgressSummary").textContent = completed + " of " + total + " sessions complete (" + percent + "%)";
    $("memberProgressMeter").style.width = percent + "%";
    weeks.forEach(function (week, weekIndex) {
      var workouts = Array.isArray(week.workouts) ? week.workouts : [];
      var weekDone = workouts.filter(function (workout) { return !!workout.done; }).length;
      var group = el("details", "progress-week");
      group.open = weekIndex === (firstIncompleteWeek === -1 ? 0 : firstIncompleteWeek);
      group.appendChild(el("summary", "", "Week " + (week.number || weekIndex + 1) + " · " + weekDone + "/" + workouts.length + " sessions"));
      workouts.forEach(function (workout, workoutIndex) {
        var label = el("label", "progress-workout"), checkbox = el("input");
        checkbox.type = "checkbox"; checkbox.className = "progress-check"; checkbox.checked = !!workout.done;
        checkbox.dataset.weekIndex = String(weekIndex); checkbox.dataset.workoutIndex = String(workoutIndex);
        checkbox.setAttribute("aria-label", "Mark " + (workout.day || "workout") + " " + (workout.name || "session") + " complete");
        var copy = el("span", "progress-workout-copy");
        copy.appendChild(el("strong", "", (workout.day || "Workout") + " · " + (workout.name || "Training session")));
        if (Number.isFinite(Number(workout.distanceKm))) copy.appendChild(el("small", "", Number(workout.distanceKm).toFixed(1) + " km"));
        label.appendChild(checkbox); label.appendChild(copy); group.appendChild(label);
      });
      list.appendChild(group);
    });
  }
  function renderTeamFeed(account) {
    var visible = !!guestView || (!!account && !isAdmin(account));
    $("teamFeed").hidden = true;
    if (!visible) return;
    var feed = $("teamFeedList"), posts = [];
    feed.innerHTML = "";
    progressRecords.forEach(function (record) {
      if (account && record.owner === account.u) return;
      var plan = record.plan;
      if (!plan || !Array.isArray(plan.weeks)) return;
      var member = memberFor(record.owner), accountRecord = users.filter(function (user) { return user.u === record.owner; })[0];
      var name = member && member.name || accountRecord && (accountRecord.display || accountRecord.u) || record.owner;
      plan.weeks.forEach(function (week, weekIndex) {
        (Array.isArray(week.workouts) ? week.workouts : []).forEach(function (workout) {
          if (!workout.done) return;
          posts.push({
            name: name, workout: workout.name || "Training session", day: workout.day || "Workout",
            week: week.number || weekIndex + 1, distanceKm: workout.distanceKm, completedAt: Number(workout.completedAt) || 0
          });
        });
      });
    });
    posts.sort(function (a, b) { return b.completedAt - a.completedAt; });
    if (!posts.length) return;
    $("teamFeed").hidden = false;
    posts.slice(0, 12).forEach(function (post) {
      var item = el("article", "team-post"), avatar = el("div", "team-post-avatar", initials(post.name));
      var copy = el("div", "team-post-copy");
      copy.appendChild(el("p", "", post.name + " completed " + post.workout));
      var detail = "Week " + post.week + " · " + post.day;
      if (Number.isFinite(Number(post.distanceKm))) detail += " · " + Number(post.distanceKm).toFixed(1) + " km";
      copy.appendChild(el("small", "", detail + " · " + dateLabel(post.completedAt)));
      item.appendChild(avatar); item.appendChild(copy); feed.appendChild(item);
    });
  }
  function msg(id, t) { $(id).textContent = t || ""; $(id).hidden = !t; }
  function dateLabel(value) { return value > 0 ? new Date(value).toLocaleDateString() : "Not recorded"; }
  function initials(name) {
    return String(name || "").trim().split(/\s+/).slice(0, 2).map(function (part) { return part.charAt(0); }).join("").toUpperCase() || "?";
  }
  function addCell(row, text) { var cell = el("td", "", text); row.appendChild(cell); return cell; }
  function renderAdminTeamProgress() {
    var rows = $("adminTeamProgressRows"), now = new Date();
    var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    var weekStart = new Date(today.getTime());
    weekStart.setDate(weekStart.getDate() - (weekStart.getDay() + 6) % 7);
    var weekEnd = new Date(weekStart.getTime());
    weekEnd.setDate(weekEnd.getDate() + 7);
    var activePlans = 0, weeklyWorkouts = 0, upcomingRaces = 0;
    var runners = users.filter(function (account) { return !isAdmin(account); }).map(function (account) {
      var member = memberFor(account.u), record = progressFor(account.u);
      var plan = record && record.plan;
      var weeks = plan && Array.isArray(plan.weeks) ? plan.weeks : [];
      var total = 0, completed = 0, lastWorkout = null;
      weeks.forEach(function (week) {
        var workouts = Array.isArray(week.workouts) ? week.workouts : [];
        workouts.forEach(function (workout) {
          total++;
          if (!workout.done) return;
          completed++;
          var completedAt = Number(workout.completedAt);
          if (!Number.isFinite(completedAt) || completedAt <= 0 || completedAt > now.getTime()) return;
          if (completedAt >= weekStart.getTime() && completedAt < weekEnd.getTime()) weeklyWorkouts++;
          if (!lastWorkout || completedAt > lastWorkout.completedAt) {
            lastWorkout = { name: workout.name || "Training session", completedAt: completedAt };
          }
        });
      });
      if (total > completed && total > 0) activePlans++;

      var goal = member && isValidRaceGoal(member.goalRace) ? member.goalRace : null;
      var raceDate = goal ? new Date(goal.date + "T00:00:00") : null;
      var daysUntil = raceDate ? Math.round((raceDate.getTime() - today.getTime()) / 86400000) : null;
      if (goal && daysUntil >= 0) upcomingRaces++;

      var displayName = String((member && member.name) || account.display || account.u || "Runner");
      var username = String(account.u || "");
      var goalName = goal ? goal.name : "";
      var planTitle = plan && total ? String(plan.title || "Saved training plan") : "";
      return {
        account: account,
        displayName: displayName,
        username: username,
        goal: goal,
        raceDate: raceDate,
        daysUntil: daysUntil,
        plan: plan,
        planTitle: planTitle,
        total: total,
        completed: completed,
        lastWorkout: lastWorkout,
        searchText: [displayName, username, goalName, planTitle].join(" ").toLowerCase()
      };
    });

    $("adminActivePlanCount").textContent = String(activePlans);
    $("adminWeeklyWorkoutCount").textContent = String(weeklyWorkouts);
    $("adminUpcomingRaceCount").textContent = String(upcomingRaces);

    runners.sort(function (a, b) {
      var aUpcoming = !!a.goal && a.daysUntil >= 0, bUpcoming = !!b.goal && b.daysUntil >= 0;
      if (aUpcoming && bUpcoming && a.daysUntil !== b.daysUntil) return a.daysUntil - b.daysUntil;
      if (aUpcoming !== bUpcoming) return aUpcoming ? -1 : 1;
      return a.displayName.localeCompare(b.displayName);
    });
    var query = $("adminTeamSearch").value.trim().toLowerCase();
    var visibleCount = 0;
    rows.innerHTML = "";
    runners.forEach(function (runner) {
      if (query && runner.searchText.indexOf(query) === -1) return;
      visibleCount++;
      var row = el("tr"), runnerCell = el("td");
      runnerCell.appendChild(el("strong", "admin-team-runner-name", runner.displayName));
      if (runner.username && runner.username.toLowerCase() !== runner.displayName.toLowerCase()) {
        runnerCell.appendChild(el("small", "", "@" + runner.username));
      }
      row.appendChild(runnerCell);

      var raceCell = el("td");
      if (runner.goal && runner.daysUntil >= 0) {
        raceCell.appendChild(el("strong", "", runner.goal.name));
        var countdown = runner.daysUntil === 0 ? "Today" : runner.daysUntil === 1 ? "Tomorrow" : runner.daysUntil + " days to go";
        raceCell.appendChild(el("small", "", runner.raceDate.toLocaleDateString() + " · " + countdown));
      } else if (runner.goal) {
        raceCell.appendChild(el("strong", "admin-team-muted", "No upcoming race"));
        raceCell.appendChild(el("small", "", "Past goal: " + runner.goal.name + " · " + runner.raceDate.toLocaleDateString()));
      } else {
        raceCell.appendChild(el("span", "admin-team-muted", "No upcoming goal"));
      }
      row.appendChild(raceCell);

      var planCell = el("td");
      if (runner.total > 0) {
        var percent = Math.round(runner.completed / runner.total * 100);
        var planSummary = el("div", "admin-team-plan");
        planSummary.appendChild(el("strong", "", runner.planTitle));
        planSummary.appendChild(el("small", "", runner.completed + " of " + runner.total + " sessions · " + percent + "%"));
        var progress = el("div", "admin-team-plan-track"), meter = el("span");
        progress.setAttribute("role", "progressbar");
        progress.setAttribute("aria-label", runner.displayName + " training plan completion");
        progress.setAttribute("aria-valuemin", "0");
        progress.setAttribute("aria-valuemax", "100");
        progress.setAttribute("aria-valuenow", String(percent));
        meter.style.width = percent + "%";
        progress.appendChild(meter);
        planSummary.appendChild(progress);
        planCell.appendChild(planSummary);
      } else {
        planCell.appendChild(el("span", "admin-team-muted", "No saved plan"));
      }
      row.appendChild(planCell);

      var activityCell = el("td");
      if (runner.lastWorkout) {
        activityCell.appendChild(el("strong", "", runner.lastWorkout.name));
        activityCell.appendChild(el("small", "", "Completed " + dateLabel(runner.lastWorkout.completedAt)));
      } else {
        activityCell.appendChild(el("span", "admin-team-muted", "No completed workouts"));
      }
      row.appendChild(activityCell);
      rows.appendChild(row);
    });
    if (!visibleCount) {
      var emptyRow = el("tr"), emptyCell = addCell(emptyRow, query ? "No runners match your search." : "No member accounts yet.");
      emptyCell.colSpan = 4;
      emptyCell.className = "admin-empty";
      rows.appendChild(emptyRow);
    }
  }
  function setAdminPanel(name) {
    var panels = { overview: "adminPanelOverview", accounts: "adminPanelAccounts", profiles: "adminPanelProfiles" };
    Object.keys(panels).forEach(function (key) { $(panels[key]).hidden = key !== name; });
    Array.prototype.forEach.call(document.querySelectorAll("[data-admin-panel]"), function (button) {
      var selected = button.getAttribute("data-admin-panel") === name;
      button.className = selected ? "on" : "";
      if (selected) button.setAttribute("aria-current", "page");
      else button.removeAttribute("aria-current");
    });
  }
  Array.prototype.forEach.call(document.querySelectorAll("[data-admin-panel]"), function (button) {
    button.addEventListener("click", function () { setAdminPanel(button.getAttribute("data-admin-panel")); });
  });
  $("adminTeamSearch").addEventListener("input", renderAdminTeamProgress);
  $("cancelAdminPasswordReset").addEventListener("click", function () { $("adminPasswordResetDialog").close(); });
  $("adminPasswordResetDialog").addEventListener("close", function () {
    passwordResetAccount = null;
    $("adminPasswordResetForm").reset();
    msg("adminPasswordResetErr", "");
  });
  $("adminPasswordResetForm").addEventListener("submit", function (event) {
    event.preventDefault();
    msg("adminPasswordResetErr", "");
    if (!isAdmin(who())) return msg("adminPasswordResetErr", "Only the administrator can reset member passwords.");
    var target = passwordResetAccount && users.filter(function (account) {
      return account.u === passwordResetAccount.u;
    })[0];
    if (!target || isAdmin(target)) return msg("adminPasswordResetErr", "This member account is no longer available.");
    var password = $("adminResetPassword").value;
    if (password.length < 6) return msg("adminPasswordResetErr", "Use at least 6 characters for the new password.");
    if (password !== $("adminResetPasswordConfirm").value) return msg("adminPasswordResetErr", "The passwords do not match.");
    var passwordSalt = salt();
    hash(password, passwordSalt).then(function (passwordHash) {
      var updatedTarget = Object.assign({}, target, { s1: passwordSalt, h1: passwordHash });
      var nextUsers = users.map(function (account) {
        return account.u === target.u ? updatedTarget : account;
      });
      if (!save("cr_users", nextUsers)) return msg("adminPasswordResetErr", "Could not save the new password on this device.");
      users = nextUsers;
      $("adminPasswordResetDialog").close();
      $("adminAccountStatus").textContent = "Password updated. Share the new password with the member; their existing PIN is still required.";
      $("adminAccountStatus").hidden = false;
    }).catch(function () {
      msg("adminPasswordResetErr", "Could not secure the new password. Try again.");
    });
  });

  /* tabs */
  function open(immediate) {
    var update = function () {
      ["viewCalc", "viewPlan", "viewProfile"].forEach(function (i) { $(i).hidden = true; });
      $("viewTeam").hidden = false;
      document.body.classList.add("team-view");
      document.body.classList.remove("profile-view");
      document.body.classList.toggle("admin-mode", isAdmin(who()));
      ["tabCalc", "tabPlan", "tabTeam", "tabProfile"].forEach(function (id) {
        var selected = id === "tabTeam";
        $(id).setAttribute("aria-selected", String(selected));
        $(id).tabIndex = selected ? 0 : -1;
      });
      window.scrollTo(0, 0);
    };
    var navigate = function () {
      if ($("viewTeam").hidden && !immediate) transitionPanels(update);
      else {
        cancelPanelTransition();
        update();
      }
    };
    window.dispatchEvent(new CustomEvent("cr:request-plan-navigation", { detail: { continue: navigate } }));
  }
  $("tabTeam").addEventListener("click", function () { open(false); });
  document.querySelector(".tabs").addEventListener("keydown", function (event) {
    if (["ArrowRight", "ArrowLeft", "Home", "End"].indexOf(event.key) < 0) return;
    var tabs = Array.prototype.filter.call(this.querySelectorAll('[role="tab"]'), function (tab) {
      return !tab.hidden && !tab.disabled;
    });
    var currentIndex = tabs.indexOf(document.activeElement);
    if (currentIndex < 0 || !tabs.length) return;
    var nextIndex = event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 :
      (currentIndex + (event.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
    event.preventDefault();
    tabs[nextIndex].focus();
    tabs[nextIndex].click();
  });

  function reviewCoachRequest(account, approved) {
    if (!isAdmin(who())) return msg("adminDashboardErr", "Only the administrator can review coach requests.");
    if (!account || account.requestedRole !== "coach" ||
        (account.approvalStatus !== "pending" && account.approvalStatus !== "rejected")) {
      return msg("adminDashboardErr", "This coach request is no longer available.");
    }
    if (!approved && !window.confirm("Reject the coach request from " + (account.display || account.u) + "? Their account will remain a member.")) return;
    var previousRole = account.role, previousStatus = account.approvalStatus;
    account.role = approved ? "coach" : "member";
    account.approvalStatus = approved ? "approved" : "rejected";
    if (!save("cr_users", users)) {
      account.role = previousRole;
      account.approvalStatus = previousStatus;
      return msg("adminDashboardErr", "Could not save this account decision on this device.");
    }
    render();
    $("adminAccountStatus").textContent = approved
      ? (account.display || account.u) + " is now approved as a coach."
      : (account.display || account.u) + "'s coach request was rejected; their member account remains active.";
    $("adminAccountStatus").hidden = false;
  }

  function showTeammateDetails(member) {
    if (!member || !members.some(function (item) { return item.owner === member.owner; })) return;
    $("teammateDialogTitle").textContent = member.name || "Teammate";
    var content = $("teammateDetailContent");
    content.innerHTML = "";

    var profile = el("section", "teammate-detail-section teammate-profile-details");
    var avatar = el("div", "teammate-detail-avatar");
    if (member.photo) {
      var photoImage = el("img");
      photoImage.src = member.photo;
      photoImage.alt = "";
      avatar.appendChild(photoImage);
    } else avatar.textContent = initials(member.name);
    var profileCopy = el("div", "teammate-detail-copy");
    profileCopy.appendChild(el("h3", "", member.name || "Teammate"));
    var fields = [["Role", member.role], ["Location", member.location], ["Running goal", member.goal], ["About", member.bio]];
    if (isValidRaceGoal(member.goalRace)) {
      var raceGoal = member.goalRace;
      var raceGoalText = raceGoal.name + " · " + new Date(raceGoal.date + "T00:00:00").toLocaleDateString() +
        " · " + Number(raceGoal.distanceKm).toFixed(1) + " km";
      if (Number(raceGoal.goalSeconds) > 0) raceGoalText += " · Goal " + raceTimeLabel(Number(raceGoal.goalSeconds));
      fields.push(["Next race", raceGoalText]);
    }
    fields.forEach(function (field) {
      if (field[1]) {
        var line = el("p", "teammate-detail-line");
        line.appendChild(el("strong", "", field[0] + ": "));
        line.appendChild(document.createTextNode(field[1]));
        profileCopy.appendChild(line);
      }
    });
    if (!profileCopy.querySelector(".teammate-detail-line")) {
      profileCopy.appendChild(el("p", "note", "This teammate has not added profile details yet."));
    }
    profile.appendChild(avatar);
    profile.appendChild(profileCopy);
    content.appendChild(profile);

    var eventSection = el("section", "teammate-detail-section");
    eventSection.appendChild(el("h3", "", "Race events"));
    var events = raceEvents.filter(function (record) { return record.owner === member.owner; });
    events.sort(function (a, b) { return String(b.eventDate || "").localeCompare(String(a.eventDate || "")); });
    if (!events.length) eventSection.appendChild(el("p", "note", "No race events have been shared yet."));
    events.forEach(function (record) {
      var row = el("article", "teammate-event");
      var eventHeading = el("div", "teammate-event-heading");
      eventHeading.appendChild(el("strong", "", record.name || "Race event"));
      var eventDate = new Date(String(record.eventDate || "") + "T00:00:00");
      eventHeading.appendChild(el("time", "note", isNaN(eventDate.getTime()) ? "Date not recorded" : eventDate.toLocaleDateString()));
      var distance = Number(record.distanceKm), seconds = Number(record.timeSeconds);
      var eventSummary = Number.isFinite(distance) && distance > 0 && Number.isFinite(seconds) && seconds > 0
        ? distance + " km · " + raceTimeLabel(seconds) + " · " + raceTimeLabel(Math.round(seconds / distance)) + " / km"
        : "Result details unavailable";
      row.appendChild(eventHeading);
      row.appendChild(el("p", "note", eventSummary));
      eventSection.appendChild(row);
    });
    content.appendChild(eventSection);

    var training = el("section", "teammate-detail-section");
    training.appendChild(el("h3", "", "Training progress"));
    var record = progressFor(member.owner), plan = record && record.plan;
    var weeks = plan && Array.isArray(plan.weeks) ? plan.weeks : [];
    if (!weeks.length) {
      training.appendChild(el("p", "note", "No training plan has been shared yet."));
    } else {
      var total = 0, completed = 0;
      weeks.forEach(function (week) {
        (Array.isArray(week.workouts) ? week.workouts : []).forEach(function (workout) {
          total++;
          if (workout.done) completed++;
        });
      });
      training.appendChild(el("p", "note", (plan.title || "Training plan") + " · " + completed + " of " + total + " sessions complete"));
      weeks.forEach(function (week, weekIndex) {
        var workouts = Array.isArray(week.workouts) ? week.workouts : [];
        if (!workouts.length) return;
        var weekDetails = el("details", "teammate-plan-week");
        weekDetails.appendChild(el("summary", "", "Week " + (week.number || weekIndex + 1)));
        workouts.forEach(function (workout) {
          var workoutRow = el("p", "teammate-workout");
          var label = (workout.done ? "✓ " : "○ ") + (workout.day || "Workout") + " · " + (workout.name || "Training session");
          if (Number.isFinite(Number(workout.distanceKm))) label += " · " + Number(workout.distanceKm).toFixed(1) + " km";
          workoutRow.textContent = label;
          weekDetails.appendChild(workoutRow);
        });
        training.appendChild(weekDetails);
      });
    }
    content.appendChild(training);
    $("teammateDialog").showModal();
  }

  $("closeTeammateDialog").addEventListener("click", function () { $("teammateDialog").close(); });
  $("teammateDialog").addEventListener("click", function (event) {
    if (event.target === $("teammateDialog")) $("teammateDialog").close();
  });

  /* render */
  function render() {
    var u = who(), admin = isAdmin(u), adminExists = hasAdmin();
    var listedMembers = members.filter(function (member) { return !u || admin || member.owner !== u.u; });
    var g = $("tmGrid"); g.innerHTML = "";
    listedMembers.forEach(function (m) {
      var c = el("div", "tm");
      c.dataset.owner = m.owner;
      if (m.photo) { var im = el("img", "av"); im.src = m.photo; im.alt = m.name; c.appendChild(im); }
      else c.appendChild(el("div", "av", m.name.trim().slice(0, 1).toUpperCase()));
      c.appendChild(el("h3", "", m.name));
      var activeStatus = el("span", "tm-active-status", "Active now");
      activeStatus.hidden = true;
      c.appendChild(activeStatus);
      if (m.role) c.appendChild(el("p", "rl", m.role));
      var viewDetails = el("button", "tm-view", "View profile");
      viewDetails.type = "button";
      viewDetails.setAttribute("aria-label", "View " + m.name + "'s profile, race events, and training progress");
      viewDetails.addEventListener("click", function () { showTeammateDetails(m); });
      c.appendChild(viewDetails);
      if (can(m)) {
        var a = el("div", "act"), e = el("button", "", "Edit"), d = el("button", "", "Delete");
        e.type = d.type = "button";
        e.addEventListener("click", function () { startEdit(m); });
        d.addEventListener("click", function () {
          if (!confirm("Delete " + m.name + "?")) return;
          var nextMembers = members.filter(function (x) { return x.id !== m.id; });
          if (!save("cr_members", nextMembers)) return msg("mErr", "Could not delete this profile from this device. No changes were made.");
          members = nextMembers;
          if (editId === m.id) stopEdit();
          render();
        });
        a.appendChild(e); a.appendChild(d); c.appendChild(a);
      }
      g.appendChild(c);
    });
    updatePresence();
    $("teamDirectoryTitle").textContent = u && !admin ? "Your teammates" : "Meet the team";
    $("tmEmpty").hidden = listedMembers.length > 0;
    $("teamDirectory").hidden = !((!!u && !admin) || (guestView && members.length > 0));
    $("teamNoProfiles").hidden = !(guestView && !u && members.length === 0);
    $("tabProfile").hidden = !u || admin;
    if ((!u || admin) && !$("viewProfile").hidden) open(true);
    $("authIn").hidden = !u || admin;
    $("authOut").hidden = !!u;
    var hasOwnProfile = !!u && !admin && members.some(function (member) { return member.owner === u.u; });
    var showProfileEditor = !!u && !admin && (!hasOwnProfile || !!editId);
    if (showProfileEditor && !$("profileAccess").open) $("profileAccess").showModal();
    else if (!showProfileEditor && $("profileAccess").open) $("profileAccess").close();
    $("mForm").hidden = hasOwnProfile && !editId;
    $("mTitle").hidden = hasOwnProfile && !editId;
    $("memberProfileNote").hidden = !hasOwnProfile || !!editId;
    $("authCard").hidden = !!u || admin;
    $("viewAsGuest").hidden = !!u || guestView;
    $("guestNote").hidden = !!u || !guestView;
    $("adminAccess").hidden = !admin && (!!u || adminExists);
    $("adminSetup").hidden = adminExists;
    $("adminDashboard").hidden = !admin;
    document.body.classList.toggle("admin-mode", admin);
    renderMemberDashboard(u);
    renderTeamFeed(u);
    window.dispatchEvent(new CustomEvent("cr:member-state", { detail: { isMember: !!u && !admin } }));
    if (admin && $("viewTeam").hidden) open();
    $("adminWelcome").textContent = admin ? "Dashboard" : "";
    $("adminProfileName").textContent = admin ? (u.display || u.u) : "Administrator";
    $("adminAvatar").textContent = admin ? initials(u.display || u.u) : "CR";
    $("adminAccountCount").textContent = String(users.length);
    $("adminMemberCount").textContent = String(users.filter(function (account) { return !isAdmin(account) && account.role === "member"; }).length);
    $("adminProfileCount").textContent = String(members.length);
    var now = new Date(), monthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
    $("adminNewCount").textContent = String(users.filter(function (account) { return account.createdAt >= monthStart; }).length);
    $("signOut").hidden = !u || admin;
    $("adminAccountRows").innerHTML = "";
    $("adminProfileRows").innerHTML = "";
    $("adminRecentAccounts").innerHTML = "";
    $("adminLatestUpdates").innerHTML = "";
    $("adminAccountStatus").hidden = true;
    var pendingCoachRequests = users.filter(hasPendingCoachRequest).length;
    $("adminCoachRequestsNote").textContent = pendingCoachRequests
      ? pendingCoachRequests + " coach request" + (pendingCoachRequests === 1 ? "" : "s") + " waiting for your review."
      : "No coach requests are waiting for review.";
    $("adminCoachRequestsNote").hidden = !admin;
    msg("adminDashboardErr", "");
    msg("adminClearErr", "");
    $("adminClearPinStatus").textContent = load("cr_clear_pin", null)
      ? "A clear PIN is saved on this browser. You can replace it above."
      : "Set a PIN before using Clear all data.";
    if (u) {
      $("whoami").textContent = "Signed in as " + (u.display || u.u) + " (" + (admin ? "Admin" : u.role === "coach" ? "Coach" : "Member") + ")";
    }
    if (!admin) return;
    renderAdminTeamProgress();
    users.slice().sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); }).slice(0, 5).forEach(function (account) {
      var item = el("div", "admin-list-row"), avatar = el("span", "admin-list-avatar", initials(account.display || account.u));
      var copy = el("span", "admin-list-copy"), title = el("strong", "", account.display || account.u);
      var detail = el("small", "", dateLabel(account.createdAt));
      var badgeLabel = isAdmin(account) ? "Admin" : hasPendingCoachRequest(account) ? "Coach pending" : account.role === "coach" ? "Coach" : "Member";
      var badge = el("span", isAdmin(account) ? "admin-badge admin-badge-admin" : "admin-badge", badgeLabel);
      copy.appendChild(title); copy.appendChild(detail);
      item.appendChild(avatar); item.appendChild(copy); item.appendChild(badge);
      $("adminRecentAccounts").appendChild(item);
    });
    if (!users.length) $("adminRecentAccounts").appendChild(el("p", "admin-empty", "No accounts to show."));
    members.slice().sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); }).slice(0, 4).forEach(function (member) {
      var owner = users.filter(function (account) { return account.u === member.owner; })[0];
      var item = el("div", "admin-update-row"), dot = el("span", "admin-update-dot");
      var copy = el("span", "admin-list-copy"), title = el("strong", "", member.name + " joined the team");
      var detail = el("small", "", "Added by " + (owner ? owner.display || owner.u : "Unknown"));
      var date = el("small", "admin-update-date", dateLabel(member.createdAt));
      copy.appendChild(title); copy.appendChild(detail);
      item.appendChild(dot); item.appendChild(copy); item.appendChild(date);
      $("adminLatestUpdates").appendChild(item);
    });
    if (!members.length) $("adminLatestUpdates").appendChild(el("p", "admin-empty", "No team profile activity yet."));
    users.forEach(function (account) {
      var row = el("tr");
      addCell(row, account.display || account.u);
      addCell(row, accountAccessLabel(account));
      addCell(row, dateLabel(account.createdAt));
      var actions = el("td");
      if (account.u !== u.u) {
        var actionGroup = el("div", "admin-account-actions");
        if (hasPendingCoachRequest(account) || (account.requestedRole === "coach" && account.approvalStatus === "rejected")) {
          var approveCoach = el("button", "table-action", "Approve coach");
          approveCoach.type = "button";
          approveCoach.addEventListener("click", function () { reviewCoachRequest(account, true); });
          actionGroup.appendChild(approveCoach);
          if (hasPendingCoachRequest(account)) {
            var rejectCoach = el("button", "table-action", "Reject request");
            rejectCoach.type = "button";
            rejectCoach.addEventListener("click", function () { reviewCoachRequest(account, false); });
            actionGroup.appendChild(rejectCoach);
          }
        }
        if (!isAdmin(account)) {
          var resetPassword = el("button", "table-action", "Reset password");
          resetPassword.type = "button";
          resetPassword.addEventListener("click", function () {
            passwordResetAccount = account;
            $("adminPasswordResetName").textContent = "Set a new password for " + (account.display || account.u) + ". Their existing PIN will still be needed to sign in.";
            $("adminPasswordResetForm").reset();
            msg("adminPasswordResetErr", "");
            $("adminPasswordResetDialog").showModal();
            $("adminResetPassword").focus();
          });
          actionGroup.appendChild(resetPassword);
        }
        var remove = el("button", "table-action", "Remove");
        remove.type = "button";
        remove.addEventListener("click", function () {
          if (!confirm("Remove account " + (account.display || account.u) + " and their profile, training data, and event results?")) return;
          var nextUsers = users.filter(function (item) { return item.u !== account.u; });
          var nextMembers = members.filter(function (item) { return item.owner !== account.u; });
          var nextProgress = progressRecords.filter(function (record) { return record.owner !== account.u; });
          var nextEvents = raceEvents.filter(function (record) { return record.owner !== account.u; });
          if (!save("cr_users", nextUsers)) return msg("adminDashboardErr", "Could not save account changes on this device.");
          if (!save("cr_members", nextMembers)) {
            if (!save("cr_users", users)) return msg("adminDashboardErr", "Could not save account changes or restore the account list. Reload and verify saved data.");
            return msg("adminDashboardErr", "Could not save account changes on this device.");
          }
          if (!save("cr_progress", nextProgress)) {
            var usersRestored = save("cr_users", users), membersRestored = save("cr_members", members);
            if (!usersRestored || !membersRestored) return msg("adminDashboardErr", "Could not save account changes or restore all account data. Reload and verify saved data.");
            return msg("adminDashboardErr", "Could not save account progress changes on this device.");
          }
          if (!save("cr_events", nextEvents)) {
            var restoredUsers = save("cr_users", users), restoredMembers = save("cr_members", members), restoredProgress = save("cr_progress", progressRecords);
            if (!restoredUsers || !restoredMembers || !restoredProgress) return msg("adminDashboardErr", "Could not remove the account or restore all saved data. Reload and verify saved data.");
            return msg("adminDashboardErr", "Could not save event result changes on this device.");
          }
          users = nextUsers; members = nextMembers; progressRecords = nextProgress; raceEvents = nextEvents; render();
        });
        actionGroup.appendChild(remove);
        actions.appendChild(actionGroup);
      } else actions.textContent = "Current account";
      row.appendChild(actions);
      $("adminAccountRows").appendChild(row);
    });
    members.forEach(function (member) {
      var owner = users.filter(function (account) { return account.u === member.owner; })[0];
      var row = el("tr");
      addCell(row, member.name);
      addCell(row, member.role || "—");
      addCell(row, owner ? owner.display || owner.u : "Unknown");
      addCell(row, dateLabel(member.createdAt));
      $("adminProfileRows").appendChild(row);
    });
    if (!members.length) {
      var emptyRow = el("tr"), emptyCell = addCell(emptyRow, "No team profiles yet.");
      emptyCell.colSpan = 4;
      $("adminProfileRows").appendChild(emptyRow);
    }
  }

  /* sign in / create account */
  function refreshPinField() {
    var u = $("aUser").value.trim().toLowerCase();
    var account = users.filter(function (item) { return item.u === u; })[0];
    var hidePin = mode === "in" && isAdmin(account);
    $("aPinField").hidden = hidePin;
    if (hidePin) $("aPin").value = "";
    $("aUser").placeholder = "Username";
  }
  function validUsername(value) { return /^[a-z0-9_][a-z0-9_. -]{2,39}$/.test(value); }
  function setMode(m) {
    mode = m; var up = m === "up";
    $("modeIn").className = up ? "" : "on"; $("modeUp").className = up ? "on" : "";
    $("authTitle").textContent = up ? "Create account" : "Sign in";
    $("aBtn").textContent = up ? "Create account" : "Sign in";
    $("aPass2f").hidden = !up; msg("aErr", "");
    $("aFirstNameField").hidden = !up;
    $("aLastNameField").hidden = !up;
    $("aRoleField").hidden = !up;
    if (up) $("aStatus").hidden = true;
    $("aPass").autocomplete = up ? "new-password" : "current-password";
    refreshPinField();
  }
  $("modeIn").addEventListener("click", function () { setMode("in"); });
  $("modeUp").addEventListener("click", function () { setMode("up"); });
  $("aUser").addEventListener("input", function () {
    refreshPinField();
    $("aStatus").hidden = true;
  });
  refreshPinField();
  function done(u) {
    me = u; guestView = false; try { sessionStorage.setItem("cr_me", u); } catch (e) { }
    var profileSaved = ensureMemberProfile(who());
    ["aFirstName", "aLastName", "aUser", "aPass", "aPass2", "aPin", "adminSetupPass", "adminSetupPass2"].forEach(function (i) { $(i).value = ""; });
    $("aRequestedRole").value = "member";
    $("aStatus").hidden = true;
    refreshPinField();
    if (isAdmin(who())) setAdminPanel("overview");
    render();
    if (!profileSaved) msg("mErr", "Could not create your team profile on this device. Free browser storage, then sign in again.");
  }
  function failLogin(id) {
    if (++fails >= 5) { lockUntil = Date.now() + 30000; fails = 0; return msg(id, "Too many tries. Wait 30 seconds."); }
    msg(id, "Wrong username or password.");
  }
  $("adminSetupForm").addEventListener("submit", function (e) {
    e.preventDefault(); msg("adminSetupErr", "");
    if (!window.crypto || !crypto.subtle) return msg("adminSetupErr", "This browser can\u2019t secure logins here. Open the site over https.");
    if (hasAdmin()) return msg("adminSetupErr", "An administrator account has already been set up.");
    var display = $("adminSetupUser").value.trim(), u = display.toLowerCase();
    var pw = $("adminSetupPass").value;
    if (!/^[a-z0-9][a-z0-9_. -]{2,39}$/.test(u)) return msg("adminSetupErr", "Start with a letter or number; use 3 to 40 letters, numbers, spaces, dots, underscores or hyphens.");
    if (pw.length < 8) return msg("adminSetupErr", "Admin password must be at least 8 characters.");
    if (pw !== $("adminSetupPass2").value) return msg("adminSetupErr", "Passwords do not match.");
    if (users.some(function (x) { return x.u === u; })) return msg("adminSetupErr", "That username is already in use.");
    var s1 = salt();
    hash(pw, s1).then(function (h) {
      var admin = { u: u, display: display, s1: s1, h1: h, role: "admin", separateAdmin: true };
      admin.createdAt = Date.now();
      users.push(admin);
      if (!save("cr_users", users)) { users.pop(); return msg("adminSetupErr", "Could not save on this device (storage is blocked or full)."); }
      done(u);
    });
  });
  $("authForm").addEventListener("submit", function (e) {
    e.preventDefault(); msg("aErr", "");
    if (!window.crypto || !crypto.subtle) return msg("aErr", "This browser can\u2019t secure logins here. Open the site over https.");
    var username = $("aUser").value.trim(), u = username.toLowerCase(), pw = $("aPass").value, pin = $("aPin").value.trim();
    var rec = users.filter(function (x) { return x.u === u; })[0];
    if (mode === "up") {
      var firstName = $("aFirstName").value.trim(), lastName = $("aLastName").value.trim();
      var requestedRole = $("aRequestedRole").value === "coach" ? "coach" : "member";
      if (!firstName) return msg("aErr", "Enter your first name.");
      if (!lastName) return msg("aErr", "Enter your last name.");
      var display = firstName + " " + lastName;
      if (!validUsername(u)) return msg("aErr", "Username must be 3\u201340 characters, start with a letter, number or underscore, and use only letters, numbers, spaces, dots, underscores or hyphens.");
      if (pw.length < 6) return msg("aErr", "Password must be at least 6 characters.");
      if (!/^\d{4,6}$/.test(pin)) return msg("aErr", "PIN must be 4 to 6 digits.");
      if (pw !== $("aPass2").value) return msg("aErr", "Passwords do not match.");
      if (rec) return msg("aErr", "That username is taken.");
      var s1 = salt(), s2 = salt();
      Promise.all([hash(pw, s1), hash(pin, s2)]).then(function (h) {
        var nu = {
          u: u, display: display, s1: s1, h1: h[0], s2: s2, h2: h[1],
          role: "member", requestedRole: requestedRole === "coach" ? "coach" : null,
          approvalStatus: requestedRole === "coach" ? "pending" : null, createdAt: Date.now()
        };
        users.push(nu); if (!save("cr_users", users)) { users.pop(); return msg("aErr", "Could not save on this device (storage is blocked or full)."); }
        if (requestedRole === "coach") {
          ["aFirstName", "aLastName", "aUser", "aPass", "aPass2", "aPin"].forEach(function (i) { $(i).value = ""; });
          $("aRequestedRole").value = "member";
          setMode("in");
          $("aStatus").textContent = "Your account is ready with member access. Your coach request is waiting for admin approval.";
          $("aStatus").hidden = false;
          return;
        }
        done(u);
      });
    } else {
      if (Date.now() < lockUntil) return msg("aErr", "Too many tries. Wait " + Math.ceil((lockUntil - Date.now()) / 1000) + " seconds.");
      if (!rec) return failLogin("aErr");
      if (isAdmin(rec)) {
        return hash(pw, rec.s1).then(function (h) {
          if (h === rec.h1) { fails = 0; done(u); }
          else failLogin("aErr");
        });
      }
      if (!validUsername(u) || !/^\d{4,6}$/.test(pin)) return failLogin("aErr");
      Promise.all([hash(pw, rec.s1), hash(pin, rec.s2)]).then(function (h) { if (h[0] === rec.h1 && h[1] === rec.h2) { fails = 0; done(u); } else failLogin("aErr"); });
    }
  });
  function signOut() {
    var finishSignOut = function () {
      me = null; guestView = false;
      try { sessionStorage.removeItem("cr_me"); } catch (e) { }
      stopEdit(); setMode("in"); render();
    };
    window.dispatchEvent(new CustomEvent("cr:request-plan-navigation", { detail: { continue: finishSignOut } }));
  }
  var signOutButton = document.createElement("button");
  signOutButton.type = "button";
  signOutButton.id = "signOut";
  signOutButton.className = "toggle header-sign-out";
  signOutButton.textContent = "Sign out";
  signOutButton.hidden = true;
  document.querySelector("header").appendChild(signOutButton);
  $("signOut").addEventListener("click", signOut);
  $("adminSignOut").addEventListener("click", signOut);
  $("viewAsGuest").addEventListener("click", function () { guestView = true; render(); });
  window.addEventListener("cr:save-progress", function (event) {
    var detail = event.detail || {}, account = who(), plan = detail.plan;
    var notify = function (message, saved) {
      detail.saved = saved === true;
      window.dispatchEvent(new CustomEvent("cr:progress-saved", { detail: { message: message, saved: detail.saved } }));
    };
    if (!account || isAdmin(account)) return notify("Sign in with a team member account to save progress.");
    if (!plan || !Array.isArray(plan.weeks) || !plan.weeks.length) return notify("This plan could not be saved. Generate it again and retry.");
    var copy;
    try { copy = JSON.parse(JSON.stringify(plan)); } catch (e) { return notify("This plan could not be saved. Generate it again and retry."); }
    var nextRecords = progressRecords.slice(), index = nextRecords.findIndex(function (record) { return record.owner === account.u; });
    var savedRecord = { owner: account.u, plan: copy, savedAt: Date.now() };
    if (index === -1) nextRecords.push(savedRecord);
    else nextRecords[index] = savedRecord;
    if (!save("cr_progress", nextRecords)) return notify("Could not save your plan on this device. Free browser storage and try again.");
    progressRecords = nextRecords;
    renderMemberDashboard(account);
    renderTeamFeed(account);
    notify("Training plan saved. Mark workouts complete as you go.", true);
  });
  $("memberProgressList").addEventListener("change", function (event) {
    var input = event.target;
    if (!input.classList.contains("progress-check")) return;
    var account = who(), record = account && progressFor(account.u);
    var weekIndex = Number(input.dataset.weekIndex), workoutIndex = Number(input.dataset.workoutIndex);
    var week = record && record.plan && record.plan.weeks[weekIndex];
    var workout = week && Array.isArray(week.workouts) ? week.workouts[workoutIndex] : null;
    if (!account || isAdmin(account) || !workout) return;
    var oldDone = !!workout.done, oldCompletedAt = workout.completedAt;
    workout.done = input.checked;
    workout.completedAt = input.checked ? Date.now() : null;
    if (!save("cr_progress", progressRecords)) {
      workout.done = oldDone; workout.completedAt = oldCompletedAt;
      input.checked = oldDone;
      $("memberProgressErr").textContent = "Could not save this progress update on your device. Free browser storage and try again.";
      $("memberProgressErr").hidden = false;
      return;
    }
    $("memberProgressErr").hidden = true;
    renderMemberDashboard(account);
    renderTeamFeed(account);
  });
  function resetRaceEventForm() {
    $("raceEventForm").reset();
    $("raceEventDate").value = localDateValue(new Date());
    $("raceEventDate").max = localDateValue(new Date());
    msg("raceEventErr", "");
  }
  $("goalRaceDate").min = localDateValue(new Date());
  $("goalRaceForm").addEventListener("submit", function (event) {
    event.preventDefault();
    msg("goalRaceErr", "");
    msg("goalRaceStatus", "");
    var account = who(), member = account && !isAdmin(account) ? memberFor(account.u) : null;
    if (!member) return msg("goalRaceErr", "Sign in with a member account to set a race goal.");
    var name = $("goalRaceName").value.trim();
    var date = $("goalRaceDate").value;
    var distanceKm = Number($("goalRaceDistance").value);
    var hours = Number($("goalRaceHours").value || 0);
    var minutes = Number($("goalRaceMinutes").value || 0);
    var seconds = Number($("goalRaceSeconds").value || 0);
    if (!name) return msg("goalRaceErr", "Enter a race name.");
    if (!isValidDateValue(date) || date < localDateValue(new Date())) {
      return msg("goalRaceErr", "Choose today or a future race date.");
    }
    if (!Number.isFinite(distanceKm) || distanceKm < 0.01 || distanceKm > 200) {
      return msg("goalRaceErr", "Enter a distance between 0.01 and 200 km.");
    }
    if (![hours, minutes, seconds].every(function (value) { return Number.isInteger(value) && value >= 0; }) || minutes > 59 || seconds > 59) {
      return msg("goalRaceErr", "Enter a valid goal time. Minutes and seconds must be between 0 and 59.");
    }
    var goalSeconds = hours * 3600 + minutes * 60 + seconds;
    var previousGoal = member.goalRace;
    member.goalRace = {
      name: name,
      date: date,
      distanceKm: distanceKm,
      goalSeconds: goalSeconds || null
    };
    if (!save("cr_members", members)) {
      if (previousGoal === undefined) delete member.goalRace;
      else member.goalRace = previousGoal;
      return msg("goalRaceErr", "Could not save your race goal on this device. Free browser storage and try again.");
    }
    $("goalRaceEditor").open = false;
    renderMemberDashboard(account);
    msg("goalRaceStatus", "Race goal saved.");
  });
  $("removeRaceGoal").addEventListener("click", function () {
    var account = who(), member = account && !isAdmin(account) ? memberFor(account.u) : null;
    if (!member || !member.goalRace) return;
    var previousGoal = member.goalRace;
    delete member.goalRace;
    if (!save("cr_members", members)) {
      member.goalRace = previousGoal;
      return msg("goalRaceStatus", "Could not remove your race goal on this device.");
    }
    renderMemberDashboard(account);
    msg("goalRaceStatus", "Race goal removed.");
  });
  $("overviewPlanAction").addEventListener("click", function () {
    if (this.dataset.action === "progress") {
      document.querySelector(".member-progress-card").scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    $("memberMakePlan").click();
  });
  $("raceEventDate").value = localDateValue(new Date());
  $("raceEventDate").max = localDateValue(new Date());
  $("goalRaceDate").value = "";
  $("addRaceEvent").addEventListener("click", function () {
    var account = who();
    if (!account || isAdmin(account)) return;
    resetRaceEventForm();
    msg("raceEventsErr", "");
    msg("raceEventStatus", "");
    $("raceEventDialog").showModal();
    $("raceEventName").focus();
  });
  $("cancelRaceEvent").addEventListener("click", function () {
    $("raceEventDialog").close();
  });
  $("raceEventDialog").addEventListener("close", resetRaceEventForm);
  $("raceEventDialog").addEventListener("click", function (event) {
    if (event.target === $("raceEventDialog")) $("raceEventDialog").close();
  });
  $("raceEventForm").addEventListener("submit", function (event) {
    event.preventDefault();
    msg("raceEventErr", "");
    msg("raceEventsErr", "");
    var account = who();
    if (!account || isAdmin(account)) return msg("raceEventErr", "Sign in with a member account to save an event result.");
    var name = $("raceEventName").value.trim();
    var distanceKm = Number($("raceEventDistance").value);
    var hours = Number($("raceEventHours").value || 0);
    var minutes = Number($("raceEventMinutes").value || 0);
    var seconds = Number($("raceEventSeconds").value || 0);
    var eventDate = $("raceEventDate").value;
    if (!name) return msg("raceEventErr", "Enter the event name.");
    if (!Number.isFinite(distanceKm) || distanceKm <= 0) return msg("raceEventErr", "Enter a distance greater than zero.");
    if (![hours, minutes, seconds].every(function (value) { return Number.isInteger(value) && value >= 0; }) || minutes > 59 || seconds > 59) {
      return msg("raceEventErr", "Enter a valid finish time. Minutes and seconds must be between 0 and 59.");
    }
    if (!isValidDateValue(eventDate)) return msg("raceEventErr", "Choose a valid event date.");
    if (eventDate > localDateValue(new Date())) return msg("raceEventErr", "Event results cannot be dated in the future.");
    var timeSeconds = hours * 3600 + minutes * 60 + seconds;
    if (!timeSeconds) return msg("raceEventErr", "Enter a finish time greater than zero.");
    var nextEvents = raceEvents.slice();
    nextEvents.push({
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 8),
      owner: account.u, name: name, distanceKm: distanceKm, timeSeconds: timeSeconds,
      eventDate: eventDate, createdAt: Date.now()
    });
    if (!save("cr_events", nextEvents)) return msg("raceEventErr", "Could not save this event result on your device. Free browser storage and try again.");
    raceEvents = nextEvents;
    renderRaceEvents(account);
    $("raceEventDialog").close();
    msg("raceEventStatus", "Event result saved.");
  });
  $("raceEventsList").addEventListener("click", function (event) {
    var button = event.target.closest && event.target.closest("button[data-event-id]");
    if (!button) return;
    var account = who();
    if (!account || isAdmin(account)) return;
    var nextEvents = raceEvents.filter(function (record) {
      return record.id !== button.dataset.eventId || record.owner !== account.u;
    });
    if (nextEvents.length === raceEvents.length) return;
    if (!save("cr_events", nextEvents)) return msg("raceEventsErr", "Could not remove this event result from your device.");
    raceEvents = nextEvents;
    msg("raceEventErr", "");
    msg("raceEventsErr", "");
    msg("raceEventStatus", "Event result removed.");
    renderRaceEvents(account);
  });
  $("adminOpenCalc").addEventListener("click", function () { document.body.classList.remove("admin-mode"); $("tabCalc").click(); });
  $("adminOpenPlan").addEventListener("click", function () { document.body.classList.remove("admin-mode"); $("tabPlan").click(); });
  $("adminClearPinForm").addEventListener("submit", function (e) {
    e.preventDefault();
    msg("adminClearErr", "");
    if (!isAdmin(who())) return msg("adminClearErr", "Only the administrator can set the clear PIN.");
    if (!window.crypto || !crypto.subtle) return msg("adminClearErr", "This browser cannot securely save a PIN. Open the site over HTTPS.");
    var pin = $("adminClearPin").value.trim();
    if (!/^\d{4}$/.test(pin)) return msg("adminClearErr", "Enter exactly 4 digits for the clear PIN.");
    if (pin !== $("adminClearPinConfirm").value.trim()) return msg("adminClearErr", "The PIN entries do not match.");
    var pinSalt = salt();
    hash(pin, pinSalt).then(function (pinHash) {
      if (!save("cr_clear_pin", { s: pinSalt, h: pinHash })) return msg("adminClearErr", "Could not save the clear PIN on this device.");
      $("adminClearPin").value = "";
      $("adminClearPinConfirm").value = "";
      $("adminClearPinStatus").textContent = "Clear PIN saved on this browser. Enter it to confirm a clear.";
    }).catch(function () {
      msg("adminClearErr", "Could not secure the clear PIN. Try again.");
    });
  });
  $("adminClearAll").addEventListener("click", function () {
    msg("adminClearErr", "");
    if (!isAdmin(who())) return msg("adminClearErr", "Only the administrator can clear data.");
    var pinRecord = load("cr_clear_pin", null);
    if (!pinRecord || typeof pinRecord.s !== "string" || typeof pinRecord.h !== "string") {
      return msg("adminClearErr", "Set a 4-digit clear PIN before clearing data.");
    }
    if (!window.crypto || !crypto.subtle) return msg("adminClearErr", "This browser cannot verify the PIN. Open the site over HTTPS.");
    var enteredPin = window.prompt("Enter your 4-digit clear PIN to continue.");
    if (enteredPin === null) return;
    if (!/^\d{4}$/.test(enteredPin)) return msg("adminClearErr", "Enter exactly 4 digits.");
    hash(enteredPin, pinRecord.s).then(function (pinHash) {
      if (pinHash !== pinRecord.h) return msg("adminClearErr", "That clear PIN is incorrect. No data was changed.");
      if (!window.confirm("Permanently remove every member account, team profile, training plan, and event result? Your admin account and clear PIN will stay.")) return;
      var currentAdmin = who(), nextUsers = users.filter(isAdmin);
      if (!currentAdmin || !nextUsers.some(function (account) { return account.u === currentAdmin.u; })) {
        return msg("adminClearErr", "Could not verify the current admin account. No data was changed.");
      }
      var previousMembers = members, previousProgress = progressRecords, previousEvents = raceEvents;
      if (!save("cr_members", [])) return msg("adminClearErr", "Could not clear team profiles on this device.");
      if (!save("cr_progress", [])) {
        if (!save("cr_members", previousMembers)) return msg("adminClearErr", "Could not clear progress or restore team profiles. Reload and check saved data.");
        return msg("adminClearErr", "Could not clear training progress. No data was cleared.");
      }
      if (!save("cr_events", [])) {
        var membersRestoredFromEvents = save("cr_members", previousMembers), progressRestoredFromEvents = save("cr_progress", previousProgress);
        if (!membersRestoredFromEvents || !progressRestoredFromEvents) return msg("adminClearErr", "Could not clear event results or restore all team data. Reload and check saved data.");
        return msg("adminClearErr", "Could not clear event results. No data was cleared.");
      }
      if (!save("cr_users", nextUsers)) {
        var membersRestored = save("cr_members", previousMembers), progressRestored = save("cr_progress", previousProgress), eventsRestored = save("cr_events", previousEvents);
        if (!membersRestored || !progressRestored || !eventsRestored) return msg("adminClearErr", "Could not save accounts or restore all team data. Reload and check saved data.");
        return msg("adminClearErr", "Could not save the account changes. No data was cleared.");
      }
      users = nextUsers;
      members = [];
      progressRecords = [];
      raceEvents = [];
      setAdminPanel("overview");
      render();
      $("adminClearPinStatus").textContent = "Member accounts, team profiles, training plans, and event results cleared. Your admin account and clear PIN remain.";
    }).catch(function () {
      msg("adminClearErr", "Could not verify the clear PIN. No data was changed.");
    });
  });

  /* member form */
  function stopEdit() { editId = null; photo = "";["mName", "mRole", "mLocation", "mGoal", "mBio", "mPhoto"].forEach(function (i) { $(i).value = ""; }); $("mTitle").textContent = "Add a team member"; $("mBtn").textContent = "Save member"; $("mCancel").hidden = true; msg("mErr", ""); }
  function startEdit(m) {
    $("tabProfile").click(); editId = m.id; photo = m.photo || ""; $("mName").value = m.name; $("mRole").value = m.role || ""; $("mLocation").value = m.location || ""; $("mGoal").value = m.goal || ""; $("mBio").value = m.bio || "";
    $("profileAccess").showModal(); $("authIn").hidden = false; $("mTitle").hidden = false;
    $("mForm").hidden = false; $("memberProfileNote").hidden = true;
    $("mTitle").textContent = "Edit " + m.name; $("mBtn").textContent = "Save changes"; $("mCancel").hidden = false; $("mName").focus();
  }
  $("editMyProfile").addEventListener("click", function () {
    var account = who(), member = account && memberFor(account.u);
    if (member) startEdit(member);
  });
  $("memberMakePlan").addEventListener("click", function () { $("tabPlan").click(); });
  $("mCancel").addEventListener("click", function () { stopEdit(); render(); });
  $("profileAccess").addEventListener("cancel", function (event) {
    event.preventDefault();
    if (!editId) return;
    stopEdit(); render();
  });
  $("mPhoto").addEventListener("change", function () {
    var f = this.files[0]; if (!f) return;
    if (!/^image\//.test(f.type)) { msg("mErr", "Choose an image file."); this.value = ""; return; }
    var r = new FileReader();
    r.onload = function () {
      var im = new Image();
      im.onload = function () {
        var sc = Math.min(1, 320 / Math.max(im.width, im.height)), cv = document.createElement("canvas");
        cv.width = Math.round(im.width * sc); cv.height = Math.round(im.height * sc);
        cv.getContext("2d").drawImage(im, 0, 0, cv.width, cv.height); photo = cv.toDataURL("image/jpeg", 0.8); msg("mErr", "");
      };
      im.onerror = function () { msg("mErr", "That image could not be read."); };
      im.src = r.result;
    };
    r.readAsDataURL(f);
  });
  $("mForm").addEventListener("submit", function (e) {
    e.preventDefault(); var u = who(); if (!u) return;
    var name = $("mName").value.trim();
    if (!name) return msg("mErr", "Enter a name.");
    var data = { name: name, role: $("mRole").value.trim(), location: $("mLocation").value.trim(), goal: $("mGoal").value.trim(), bio: $("mBio").value.trim(), photo: photo };
    var editedMember = null, previousData = null;
    if (editId) {
      editedMember = members.filter(function (x) { return x.id === editId; })[0];
      if (!editedMember || !can(editedMember)) return msg("mErr", "You can\u2019t edit this card.");
      previousData = Object.assign({}, editedMember);
      Object.assign(editedMember, data);
    } else {
      if (u.role !== "admin" && members.some(function (x) { return x.owner === u.u; })) return msg("mErr", "You already have a card. Edit it instead.");
      data.id = Date.now().toString(36); data.owner = u.u; data.createdAt = Date.now(); members.push(data);
    }
    if (!save("cr_members", members)) {
      if (editedMember) Object.assign(editedMember, previousData);
      else members.pop();
      return msg("mErr", "Could not save your profile on this device. Your saved profile was left unchanged; free browser storage and try again.");
    }
    stopEdit(); render();
  });
  var restoredUser = who(), restoredProfileSaved = !restoredUser || ensureMemberProfile(restoredUser);
  render();
  if (!restoredProfileSaved) msg("mErr", "Could not create your team profile on this device. Free browser storage, then sign in again.");
  if (roleMigrationError) msg("adminSetupErr", roleMigrationError);
})();

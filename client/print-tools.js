(function () {
  var bridge = window.ArtisBridge;
  if (!bridge) return;

  var features = bridge.features || {};
  var evalHost = bridge.evalHost;
  var showToast = bridge.showToast;

  var PRINT_PROFILES = {
    offset:      { name: "Offset / Digital Sheet", bleed: 3,  minPpi: 300, tac: 300, unit: "mm" },
    stickers:    { name: "Stickers & Packaging",   bleed: 2,  minPpi: 300, tac: 300, unit: "mm" },
    largeformat: { name: "Large Format / Banner",  bleed: 25, minPpi: 150, tac: 280, unit: "cm" },
    dtf:         { name: "DTF / Sublimation",      bleed: 0,  minPpi: 300, tac: 260, unit: "in" }
  };

  /* ========================================================================
   * 1. PRINT JOB PROFILE SWITCHER (ArtisPrintProfile)
   * ====================================================================== */
  var ArtisPrintProfile = (function () {
    var selProfile = document.getElementById("print-profile");
    var inpBleed = document.getElementById("print-bleed");
    var inpMinPpi = document.getElementById("print-min-ppi");
    var inpTac = document.getElementById("print-tac");

    function applyProfile(key) {
      var p = PRINT_PROFILES[key] || PRINT_PROFILES.offset;
      if (inpBleed) inpBleed.value = String(p.bleed);
      if (inpMinPpi) inpMinPpi.value = String(p.minPpi);
      if (inpTac) inpTac.value = String(p.tac);
      var proofUnit = document.getElementById("proof-unit");
      if (proofUnit && p.unit) {
        proofUnit.value = p.unit;
        if (proofUnit._syncCustomTrigger) proofUnit._syncCustomTrigger();
      }
      showToast("Profile: " + p.name + " (" + p.minPpi + " PPI, " + p.tac + "% TAC)", "idle");
    }

    function init() {
      if (!features.printProfileSwitcher || !selProfile) return;
      selProfile.addEventListener("change", function () {
        applyProfile(selProfile.value);
      });
    }

    function getValues() {
      var key = selProfile ? selProfile.value : "offset";
      var p = PRINT_PROFILES[key] || PRINT_PROFILES.offset;
      return {
        key: key,
        name: p.name,
        bleed: inpBleed ? (parseFloat(inpBleed.value) || 0) : p.bleed,
        minPpi: inpMinPpi ? (parseFloat(inpMinPpi.value) || p.minPpi) : p.minPpi,
        tacLimit: inpTac ? (parseFloat(inpTac.value) || p.tac) : p.tac
      };
    }

    return { init: init, getValues: getValues };
  })();

  /* ========================================================================
   * 2. CLIENT PROOF & DIMENSION GENERATOR (ArtisClientProof)
   * ====================================================================== */
  var ArtisClientProof = (function () {
    var selUnit = document.getElementById("proof-unit");
    var selFmt = document.getElementById("proof-format");
    var selScope = document.getElementById("proof-scope");
    var chkClean = document.getElementById("proof-autoclean");
    var btnProof = document.getElementById("btn-generate-proof");

    function init() {
      if (!features.clientProofGenerator || !btnProof) return;
      btnProof.addEventListener("click", function () {
        var prof = ArtisPrintProfile.getValues();
        var opts = {
          unit: selUnit ? selUnit.value : "mm",
          format: selFmt ? selFmt.value : "JPG",
          scope: selScope ? selScope.value : "artboard",
          autoClean: chkClean ? chkClean.checked : true,
          profileName: prof.name
        };
        evalHost("Artis_ClientProof_generate", [opts], btnProof);
      });
    }

    return { init: init };
  })();

  /* ========================================================================
   * 3. PREPRESS PREFLIGHT + AUTO-FIXER (ArtisPreflight)
   * ====================================================================== */
  var ArtisPreflight = (function () {
    var inpHairline = document.getElementById("preflight-hairline");
    var btnScan = document.getElementById("btn-preflight-scan");
    var btnFixAll = document.getElementById("btn-preflight-fix-all");
    var issuesList = document.getElementById("preflight-issues-list");

    function getScanOpts() {
      var prof = ArtisPrintProfile.getValues();
      return {
        minPpi: prof.minPpi,
        tacLimit: prof.tacLimit,
        hairlinePt: inpHairline ? (parseFloat(inpHairline.value) || 0.25) : 0.25
      };
    }

    function renderIssues(issues) {
      if (!issuesList) return;
      issuesList.innerHTML = "";
      var shown = 0;
      for (var i = 0; i < issues.length; i++) {
        (function (iss) {
          if (!iss.count) return;
          shown++;
          var chip = document.createElement("span");
          chip.className = "preflight-chip has-issues";

          var lbl = document.createElement("span");
          lbl.textContent = iss.label + ":";
          var cnt = document.createElement("span");
          cnt.className = "preflight-chip-count";
          cnt.textContent = String(iss.count);
          chip.appendChild(lbl);
          chip.appendChild(cnt);

          if (iss.canSelect) {
            var selBtn = document.createElement("button");
            selBtn.type = "button";
            selBtn.className = "preflight-chip-btn";
            selBtn.textContent = "Select";
            selBtn.addEventListener("click", function () {
              evalHost("Artis_Preflight_selectIssue", [iss.key], selBtn);
            });
            chip.appendChild(selBtn);
          }

          if (iss.canFix) {
            var fixBtn = document.createElement("button");
            fixBtn.type = "button";
            fixBtn.className = "preflight-chip-btn";
            fixBtn.textContent = "Fix";
            fixBtn.addEventListener("click", function () {
              evalHost("Artis_Preflight_fixIssue", [iss.key, getScanOpts()], fixBtn, function () {
                runScan(true);
              });
            });
            chip.appendChild(fixBtn);
          }

          issuesList.appendChild(chip);
        })(issues[i]);
      }
      if (shown === 0) {
        var okTag = document.createElement("span");
        okTag.className = "swatch-tag";
        okTag.textContent = "0 issues";
        issuesList.appendChild(okTag);
      }
    }

    function runScan(quiet) {
      evalHost("Artis_Preflight_scan", [getScanOpts()], btnScan, function (res) {
        if (res.data && res.data.issues) {
          renderIssues(res.data.issues);
        }
      }, !!quiet);
    }

    function init() {
      if (!features.prepressPreflight) return;
      if (btnScan) {
        btnScan.addEventListener("click", function () {
          runScan(false);
        });
      }
      if (btnFixAll) {
        btnFixAll.addEventListener("click", function () {
          evalHost("Artis_Preflight_fixIssue", ["all", getScanOpts()], btnFixAll, function () {
            runScan(true);
          });
        });
      }
    }

    return { init: init };
  })();

  /* ========================================================================
   * 4. SAFE PRINT-COPY EXPORT (ArtisPrintCopy)
   * ====================================================================== */
  var ArtisPrintCopy = (function () {
    var selFmt = document.getElementById("printcopy-format");
    var chkOutline = document.getElementById("printcopy-outline");
    var chkExpand = document.getElementById("printcopy-expand");
    var chkClean = document.getElementById("printcopy-clean");
    var chkTrim = document.getElementById("printcopy-trim");
    var btnExport = document.getElementById("btn-export-printcopy");

    function init() {
      if (!features.safePrintCopyExport || !btnExport) return;
      btnExport.addEventListener("click", function () {
        var opts = {
          format: selFmt ? selFmt.value : "PDFX4",
          outline: chkOutline ? chkOutline.checked : true,
          expand: chkExpand ? chkExpand.checked : true,
          cleanLayers: chkClean ? chkClean.checked : true,
          trimStray: chkTrim ? chkTrim.checked : true
        };
        showToast("Building safe print copy...", "idle");
        evalHost("Artis_PrintCopy_export", [opts], btnExport);
      });
    }

    return { init: init };
  })();

  /* ========================================================================
   * 5. PRESS & FINISHING MARKS STUDIO + TAC / K=0% AUDIT
   * ====================================================================== */
  var ArtisBleedMarks = (function () {
    var btnApply = document.getElementById("btn-bleed-marks");
    var btnToggle = document.getElementById("btn-marks-toggle");
    var btnClear = document.getElementById("btn-marks-clear");

    function getOpts() {
      var prof = ArtisPrintProfile.getValues();
      var elScope = document.getElementById("marks-scope");
      var elCreaseMode = document.getElementById("marks-crease-mode");
      var elLen = document.getElementById("marks-len");
      var elOff = document.getElementById("marks-offset");
      var elWt = document.getElementById("marks-weight");
      var elCut = document.getElementById("marks-cut");
      var elCrease = document.getElementById("marks-crease");
      var elReg = document.getElementById("marks-reg");
      var elBleed = document.getElementById("marks-bleed");
      var elBar = document.getElementById("marks-bar");
      var elSlug = document.getElementById("marks-slug");
      var elLock = document.getElementById("marks-lock");

      return {
        scope: elScope ? elScope.value : "active",
        creaseMode: elCreaseMode ? elCreaseMode.value : "center_v",
        markLenMm: elLen ? (parseFloat(elLen.value) || 5) : 5,
        offsetMm: elOff ? (parseFloat(elOff.value) || 3) : 3,
        strokePt: elWt ? (parseFloat(elWt.value) || 0.25) : 0.25,
        bleedMm: prof.bleed,
        cutMarks: elCut ? elCut.checked : true,
        creaseMarks: elCrease ? elCrease.checked : true,
        regMarks: elReg ? elReg.checked : true,
        bleedMarks: elBleed ? elBleed.checked : true,
        colorBar: elBar ? elBar.checked : true,
        slug: elSlug ? elSlug.checked : true,
        lockLayer: elLock ? elLock.checked : true
      };
    }

    function init() {
      if (!features.bleedCropMarks) return;
      if (btnApply) {
        btnApply.addEventListener("click", function () {
          evalHost("Artis_PrintMarks_apply", [getOpts()], btnApply);
        });
      }
      if (btnToggle) {
        btnToggle.addEventListener("click", function () {
          evalHost("Artis_PrintMarks_toggle", [], btnToggle);
        });
      }
      if (btnClear) {
        btnClear.addEventListener("click", function () {
          evalHost("Artis_PrintMarks_clear", [], btnClear);
        });
      }
    }
    return { init: init };
  })();

  var ArtisTacAudit = (function () {
    var btnAudit = document.getElementById("btn-tac-audit");
    function init() {
      if (!features.tacInkAudit || !btnAudit) return;
      btnAudit.addEventListener("click", function () {
        var prof = ArtisPrintProfile.getValues();
        evalHost("Artis_TacAudit_check", [{ tacLimit: prof.tacLimit }], btnAudit);
      });
    }
    return { init: init };
  })();

  /* Init all enabled Print tools */
  ArtisPrintProfile.init();
  ArtisClientProof.init();
  ArtisPreflight.init();
  ArtisPrintCopy.init();
  ArtisBleedMarks.init();
  ArtisTacAudit.init();
  if (typeof bridge.initPersistedControls === "function") {
    bridge.initPersistedControls([
      "print-profile", "print-bleed", "print-min-ppi", "print-tac",
      "proof-unit", "proof-format", "proof-scope", "proof-autoclean",
      "preflight-hairline",
      "printcopy-format", "printcopy-outline", "printcopy-expand", "printcopy-clean", "printcopy-trim",
      "marks-scope", "marks-crease-mode", "marks-len", "marks-offset", "marks-weight",
      "marks-cut", "marks-crease", "marks-reg", "marks-bleed", "marks-bar", "marks-slug", "marks-lock"
    ]);
  }
})();

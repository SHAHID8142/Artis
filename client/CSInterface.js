/**
 * Lightweight cross-version Adobe CEP CSInterface bridge.
 * Compatible with CEP 5.0+ on Windows and macOS, with safe browser preview fallback.
 */
(function (global) {
  function CSInterface() {
    this.hostEnvironment = null;
    if (global.__adobe_cep__) {
      try {
        this.hostEnvironment = JSON.parse(global.__adobe_cep__.getHostEnvironment());
      } catch (e) {
        this.hostEnvironment = null;
      }
    }
  }

  CSInterface.THEME_COLOR_CHANGED_EVENT = "com.adobe.csxs.events.ThemeColorChanged";

  CSInterface.prototype.isInCEP = function () {
    return typeof global.__adobe_cep__ !== "undefined";
  };

  CSInterface.prototype.evalScript = function (script, callback) {
    if (global.__adobe_cep__ && typeof global.__adobe_cep__.evalScript === "function") {
      global.__adobe_cep__.evalScript(script, callback || function () {});
    } else if (typeof callback === "function") {
      callback(JSON.stringify({
        ok: false,
        message: "Preview mode: open this panel inside Adobe Illustrator to run scripts.",
        warnings: [],
        data: null
      }));
    }
  };

  CSInterface.prototype.getHostEnvironment = function () {
    if (!this.hostEnvironment && global.__adobe_cep__) {
      try {
        this.hostEnvironment = JSON.parse(global.__adobe_cep__.getHostEnvironment());
      } catch (e) {
        return null;
      }
    }
    return this.hostEnvironment;
  };

  CSInterface.prototype.addEventListener = function (type, listener, obj) {
    if (global.__adobe_cep__ && typeof global.__adobe_cep__.addEventListener === "function") {
      global.__adobe_cep__.addEventListener(type, listener, obj);
    }
  };

  CSInterface.prototype.getSystemPath = function (pathType) {
    if (global.__adobe_cep__ && typeof global.__adobe_cep__.getSystemPath === "function") {
      var p = global.__adobe_cep__.getSystemPath(pathType);
      if (p && p.indexOf("file://") === 0) {
        p = decodeURI(p.replace(/^file:\/\//, ""));
      }
      return p;
    }
    return "";
  };

  CSInterface.prototype.getOSInformation = function () {
    if (global.__adobe_cep__ && typeof global.__adobe_cep__.getOSInformation === "function") {
      return global.__adobe_cep__.getOSInformation();
    }
    return navigator.userAgent || "";
  };

  CSInterface.prototype.registerKeyEventsInterest = function (keyEventsInterest) {
    if (global.__adobe_cep__ && typeof global.__adobe_cep__.registerKeyEventsInterest === "function") {
      return global.__adobe_cep__.registerKeyEventsInterest(keyEventsInterest);
    }
    return null;
  };

  global.CSInterface = CSInterface;
})(window);

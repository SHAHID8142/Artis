/**
 * Lightweight cross-version Adobe CEP CSInterface bridge.
 * Compatible with CEP 5.0+ on Windows and macOS, with safe browser preview fallback.
 */
(function (global) {
  function CSEvent(type, scope, appId, extensionId) {
    this.type = type;
    this.scope = scope || "APPLICATION";
    this.appId = appId || "";
    this.extensionId = extensionId || "";
    this.data = "";
  }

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

  CSInterface.prototype.getExtensionID = function () {
    if (global.__adobe_cep__ && typeof global.__adobe_cep__.getExtensionId === "function") {
      return global.__adobe_cep__.getExtensionId();
    }
    return "";
  };

  CSInterface.prototype.addEventListener = function (type, listener, obj) {
    if (global.__adobe_cep__ && typeof global.__adobe_cep__.addEventListener === "function") {
      global.__adobe_cep__.addEventListener(type, listener, obj);
    }
  };

  CSInterface.prototype.removeEventListener = function (type, listener, obj) {
    if (global.__adobe_cep__ && typeof global.__adobe_cep__.removeEventListener === "function") {
      global.__adobe_cep__.removeEventListener(type, listener, obj);
    }
  };

  CSInterface.prototype.dispatchEvent = function (event) {
    if (global.__adobe_cep__ && typeof global.__adobe_cep__.dispatchEvent === "function") {
      if (!event.appId) {
        var env = this.getHostEnvironment();
        event.appId = (env && env.appId) ? env.appId : "ILST";
      }
      if (!event.extensionId) {
        event.extensionId = this.getExtensionID() || "";
      }
      if (typeof event.data === "object") {
        event.data = JSON.stringify(event.data);
      }
      global.__adobe_cep__.dispatchEvent(event);
    }
  };

  CSInterface.prototype.requestOpenExtension = function (extensionId, params) {
    if (global.__adobe_cep__ && typeof global.__adobe_cep__.requestOpenExtension === "function") {
      global.__adobe_cep__.requestOpenExtension(extensionId, params || "");
    }
  };

  CSInterface.prototype.closeExtension = function () {
    if (global.__adobe_cep__ && typeof global.__adobe_cep__.closeExtension === "function") {
      global.__adobe_cep__.closeExtension();
    } else if (typeof global.close === "function") {
      global.close();
    }
  };

  CSInterface.prototype.resizeContent = function (width, height) {
    if (global.__adobe_cep__ && typeof global.__adobe_cep__.resizeContent === "function") {
      try {
        global.__adobe_cep__.resizeContent(Math.round(width), Math.round(height));
      } catch (e) {}
    }
  };

  CSInterface.prototype.setWindowTitle = function (title) {
    if (global.__adobe_cep__ && typeof global.__adobe_cep__.invokeSync === "function") {
      try {
        global.__adobe_cep__.invokeSync("setWindowTitle", String(title || "Artis"));
      } catch (e) {}
    }
    try {
      document.title = String(title || "Artis");
    } catch (e2) {}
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

  global.CSEvent = CSEvent;
  global.CSInterface = CSInterface;
})(window);

(function () {
  var BANNED_HOSTS = {
    localhost: true,
    "example.com": true,
    "www.example.com": true,
    "example.org": true,
    "www.example.org": true,
    "example.net": true,
    "www.example.net": true,
    "example.edu": true,
    "www.example.edu": true,
  };

  var TOKEN_MARKERS = [
    "replace_with",
    "replace_after",
    "changeme",
    "your-domain",
    "paste",
    "todo",
    "placeholder",
    "<",
    ">",
  ];

  function reservedHost(host) {
    var suffixes = [".local", ".localhost", ".test", ".invalid", ".example"];
    for (var i = 0; i < suffixes.length; i += 1) {
      if (host.endsWith(suffixes[i])) return true;
    }
    return false;
  }

  function isIp(host) {
    if (host.indexOf(":") !== -1) return true;
    return /^\d{1,3}(\.\d{1,3}){3}$/.test(host);
  }

  function httpsUrl(value) {
    if (typeof value !== "string" || value.length === 0 || value.length > 2000) return "";
    if (/\s/.test(value)) return "";
    var lowered = value.toLowerCase();
    for (var i = 0; i < TOKEN_MARKERS.length; i += 1) {
      if (lowered.indexOf(TOKEN_MARKERS[i]) !== -1) return "";
    }
    var url;
    try {
      url = new URL(value);
    } catch (error) {
      return "";
    }
    if (url.protocol !== "https:" || url.username || url.password) return "";
    var host = url.hostname.toLowerCase().replace(/\.$/, "");
    if (!host || host.indexOf(".") === -1 || BANNED_HOSTS[host] || reservedHost(host) || isIp(host)) {
      return "";
    }
    return value;
  }

  function pathEnds(value, suffix) {
    try {
      return new URL(value).pathname.toLowerCase().endsWith(suffix);
    } catch (error) {
      return false;
    }
  }

  function iosUrl(value) {
    var prefix = "itms-services://?action=download-manifest&url=";
    if (typeof value === "string" && value.indexOf(prefix) === 0) {
      var inner = value.slice(prefix.length);
      if (!httpsUrl(inner)) return "";
      if (pathEnds(inner, ".ipa") || pathEnds(inner, ".apk") || pathEnds(inner, ".aab")) return "";
      return value;
    }
    var checked = httpsUrl(value);
    if (!checked) return "";
    if (pathEnds(checked, ".ipa") || pathEnds(checked, ".apk") || pathEnds(checked, ".aab")) return "";
    return checked;
  }

  function androidUrl(value) {
    var checked = httpsUrl(value);
    if (!checked) return "";
    if (pathEnds(checked, ".aab") || pathEnds(checked, ".ipa")) return "";
    return checked;
  }

  function pageUrl(value) {
    var checked = httpsUrl(value);
    if (!checked) return "";
    if (pathEnds(checked, ".apk") || pathEnds(checked, ".aab") || pathEnds(checked, ".ipa")) return "";
    return checked;
  }

  function label(value) {
    if (typeof value !== "string") return "HUNT";
    var trimmed = value.trim();
    if (!/^[A-Za-z0-9][A-Za-z0-9 .'-]{0,39}$/.test(trimmed)) return "HUNT";
    return trimmed;
  }

  function setAction(prefix, url, readyHint, waitingHint) {
    var link = document.getElementById(prefix + "-link");
    var pending = document.getElementById(prefix + "-pending");
    var hint = document.getElementById(prefix + "-hint");
    if (!link || !pending || !hint) return;
    if (url) {
      link.href = url;
      link.hidden = false;
      pending.hidden = true;
      hint.textContent = readyHint;
      return;
    }
    link.hidden = true;
    link.removeAttribute("href");
    pending.hidden = false;
    hint.textContent = waitingHint;
  }

  function boot() {
    var config = window.HUNT_INSTALL || {};
    document.getElementById("event-label").textContent = label(config.eventLabel);

    var ios = iosUrl(config.iosInstallUrl);
    var android = androidUrl(config.androidInstallUrl);
    var web = pageUrl(config.webPlayUrl);
    var registration = pageUrl(config.deviceRegistrationUrl);

    setAction(
      "ios",
      ios,
      "Opens the iPhone install in Safari.",
      "Waiting for the install link. Register this iPhone in the meantime."
    );
    setAction(
      "android",
      android,
      "Downloads the signed APK.",
      "Waiting for the APK link."
    );
    setAction(
      "web",
      web,
      "Opens the browser game. Location works while the screen is on.",
      "Waiting for the browser link."
    );
    setAction(
      "register",
      registration,
      "Open this on the iPhone you will play with, in Safari.",
      "Waiting for the registration link."
    );

    var published = [];
    if (ios) published.push("iPhone download");
    if (android) published.push("Android download");
    if (web) published.push("browser play");
    if (registration) published.push("iPhone registration");
    var status = document.getElementById("publish-status");
    if (published.length === 0) {
      status.textContent = "No links are published yet. Buttons switch on after a real install URL is added.";
    } else {
      status.textContent = "Published: " + published.join(", ") + ".";
    }
  }

  var local = document.createElement("script");
  local.src = "config.local.js";
  local.onload = boot;
  local.onerror = boot;
  document.body.appendChild(local);
})();

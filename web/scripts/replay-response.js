// Installed only in the top frame of the dedicated replay window.
// Observe the site's own POST. Never read its request body or verification data.
(() => {
  if (
    location.origin !== "https://www.duelingbook.com" ||
    location.pathname !== "/replay"
  )
    return;
  const id = new URL(location.href).searchParams.get("id");
  const matches = (path) => {
    const url = new URL(path, location.href);
    return (
      url.protocol === "https:" &&
      /(^|\.)duelingbook\.com$/.test(url.hostname) &&
      url.pathname.endsWith("/view-replay") &&
      url.searchParams.get("id") === id
    );
  };
  const send = (data) => {
    if (Array.isArray(data?.plays) && data.plays.length)
      window.webkit.messageHandlers.replay.postMessage(JSON.stringify(data));
  };
  const open = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, path, ...args) {
    const result = open.call(this, method, path, ...args);
    if (method.toUpperCase() === "POST" && matches(path)) {
      this.addEventListener(
        "load",
        () => {
          if (this.status !== 200 || !matches(this.responseURL)) return;
          try {
            send(
              this.responseType === "json"
                ? this.response
                : JSON.parse(this.responseText),
            );
          } catch {
            /* Leave the window open for verification retries. */
          }
        },
        { once: true },
      );
    }
    return result;
  };
})();

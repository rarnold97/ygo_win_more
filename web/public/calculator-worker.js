// Keep the first request queued while .NET starts. Cancellation terminates this worker.
const startup = import("./calculator-engine/runtime.js")
  .then(async ({ dotnet }) => {
    const runtime = await dotnet.create();
    const exports = await runtime.getAssemblyExports(
      runtime.getConfig().mainAssemblyName,
    );
    return exports.Playbook.Bridge.Dispatch;
  })
  .catch((error) => error);

self.addEventListener("message", async ({ data }) => {
  try {
    const dispatch = await startup;
    if (typeof dispatch !== "function") throw dispatch;
    self.postMessage(JSON.parse(dispatch(JSON.stringify(data))));
  } catch (error) {
    self.postMessage({
      revision: data?.revision,
      status: "error",
      payload: {
        completion: "Error",
        message:
          "Calculator startup failed. Retry or rebuild the engine. " +
          error.message,
      },
    });
  }
});

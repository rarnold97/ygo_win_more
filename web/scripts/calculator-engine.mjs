import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import {
  readFileSync,
  realpathSync,
  cpSync,
  mkdtempSync,
  mkdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const revision = "be0088a303abca2df5b4478fb63b1957c10c9447";
const repo = resolve("../extern/ygo-advanced-probability-calculator-web");
const project = "YGOProbabilityCalculatorBlazor";
const staging = mkdtempSync(join(realpathSync(tmpdir()), "playbook-engine-"));
const assets = resolve("public/calculator-engine");
try {
  const head = execFileSync("git", ["-C", repo, "rev-parse", "HEAD"], {
    encoding: "utf8",
  }).trim();
  if (head !== revision)
    throw new Error(
      "Check out the calculator submodule at " +
        revision +
        " using git submodule update --init --checkout.",
    );
  const archive = join(staging, "source.tar");
  execFileSync("git", [
    "-C",
    repo,
    "archive",
    "--format=tar",
    "-o",
    archive,
    revision,
    project,
    "LICENSE",
  ]);
  execFileSync("tar", ["-xf", archive, "-C", staging]);
  const source = join(staging, project);
  cpSync("engine/Calculator.targets", join(source, "Directory.Build.targets"));
  cpSync("engine/Bridge.cs", join(staging, "Bridge.cs"));
  execFileSync(
    "dotnet",
    [
      "publish",
      source,
      "-c",
      "Release",
      "-o",
      join(staging, "out"),
      "-p:RunAOTCompilation=false",
      "-p:WasmStripILAfterAOT=false",
      "-p:PublishTrimmed=false",
      "-p:BlazorEnableCompression=false",
      "-p:CompressionEnabled=false",
      "-p:JsonSerializerIsReflectionEnabledByDefault=true",
    ],
    { stdio: "inherit" },
  );
  const framework = join(staging, "out/wwwroot/_framework");
  // dotnet.js embeds the content hashes of the WASM assemblies, including our bridge.
  const version =
    revision +
    "-" +
    createHash("sha256")
      .update(readFileSync(join(framework, "dotnet.js")))
      .digest("hex")
      .slice(0, 16);
  rmSync(assets, { recursive: true, force: true });
  const dest = join(assets, version);
  mkdirSync(dest, { recursive: true });
  cpSync(framework, join(dest, "_framework"), {
    recursive: true,
    filter: (file) => !file.endsWith("blazor.webassembly.js"),
  });
  cpSync(join(staging, "LICENSE"), join(dest, "LICENSE"));
  writeFileSync(
    join(assets, "runtime.js"),
    `export { dotnet } from "./${version}/_framework/dotnet.js";\n`,
  );
} finally {
  rmSync(staging, { recursive: true, force: true });
}

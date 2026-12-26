#!/bin/bash
set -eu
if [ "$#" -ne 3 ]; then echo "Usage: $0 PACKAGE_ROOT UNITY_PROJECT UNITY_APP" >&2; exit 2; fi
package=$(cd "$1" && pwd)
project=$(cd "$2" && pwd)
unity=$(cd "$3/Contents" && pwd)
source_dir=$(cd "$(dirname "$0")" && pwd)
mono="$unity/MonoBleedingEdge"
validator="$package/validator"
mkdir -p "$validator"
"$mono/bin/mcs" -target:library -out:"$validator/UnityEngine.CoreModule.dll" "$source_dir/UnityStub.cs"
"$mono/bin/mcs" -r:"$mono/lib/mono/4.7.2-api/Facades/netstandard.dll" -out:"$validator/validator.exe" -r:"$project/Library/ScriptAssemblies/Assembly-CSharp.dll" -r:"$project/Library/ScriptAssemblies/MDPro3.Lessons.dll" -r:"$project/Library/PackageCache/com.unity.nuget.newtonsoft-json/Runtime/Newtonsoft.Json.dll" "$source_dir/Validator.cs"
cp "$project/Library/ScriptAssemblies/Assembly-CSharp.dll" "$project/Library/ScriptAssemblies/MDPro3.Lessons.dll" "$project/Library/PackageCache/com.unity.nuget.newtonsoft-json/Runtime/Newtonsoft.Json.dll" "$project/Assets/Plugins/Managed/Mono.Data.Sqlite.dll" "$validator/"
printf '%s\n' "$unity" > "$validator/unity-contents-path"
cp "$source_dir/validate-lesson" "$package/validate-lesson"
chmod +x "$package/validate-lesson"

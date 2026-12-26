using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;

namespace MDPro3.Lessons
{
    // Parsing checks structure, not whether an engine can reproduce a recording.
    public sealed class LessonDocument
    {
        private static readonly JObject Schema = JObject.Parse(@"{""$defs"":{""Answer"":{""additionalProperties"":false,""properties"":{""action"":{""enum"":[""activate"",""summon"",""set"",""pass"",""select"",""phase"",""other""],""title"":""Action"",""type"":""string""},""copy"":{""anyOf"":[{""maxLength"":64,""minLength"":1,""pattern"":""^[a-z0-9]+(?:-[a-z0-9]+)*$"",""type"":""string""},{""type"":""null""}],""default"":null,""title"":""Copy""},""effect"":{""anyOf"":[{""maxLength"":200,""type"":""string""},{""type"":""null""}],""default"":null,""title"":""Effect""},""targets"":{""items"":{""maxLength"":64,""minLength"":1,""pattern"":""^[a-z0-9]+(?:-[a-z0-9]+)*$"",""type"":""string""},""maxItems"":64,""title"":""Targets"",""type"":""array""},""costs"":{""items"":{""maxLength"":64,""minLength"":1,""pattern"":""^[a-z0-9]+(?:-[a-z0-9]+)*$"",""type"":""string""},""maxItems"":64,""title"":""Costs"",""type"":""array""},""materials"":{""items"":{""maxLength"":64,""minLength"":1,""pattern"":""^[a-z0-9]+(?:-[a-z0-9]+)*$"",""type"":""string""},""maxItems"":64,""title"":""Materials"",""type"":""array""},""zone"":{""anyOf"":[{""maxLength"":64,""type"":""string""},{""type"":""null""}],""default"":null,""title"":""Zone""},""position"":{""anyOf"":[{""maxLength"":64,""type"":""string""},{""type"":""null""}],""default"":null,""title"":""Position""}},""required"":[""action""],""title"":""Answer"",""type"":""object""},""CardCopy"":{""additionalProperties"":false,""properties"":{""id"":{""maxLength"":64,""minLength"":1,""pattern"":""^[a-z0-9]+(?:-[a-z0-9]+)*$"",""title"":""Id"",""type"":""string""},""passcode"":{""maximum"":4294967295,""minimum"":1,""title"":""Passcode"",""type"":""integer""}},""required"":[""id"",""passcode""],""title"":""CardCopy"",""type"":""object""},""Checkpoint"":{""additionalProperties"":false,""properties"":{""turn"":{""maximum"":10000,""minimum"":1,""title"":""Turn"",""type"":""integer""},""phase"":{""maxLength"":64,""minLength"":1,""title"":""Phase"",""type"":""string""},""player_lp"":{""maximum"":999999,""minimum"":0,""title"":""Player Lp"",""type"":""integer""},""opponent_lp"":{""maximum"":999999,""minimum"":0,""title"":""Opponent Lp"",""type"":""integer""},""chain"":{""maximum"":64,""minimum"":0,""title"":""Chain"",""type"":""integer""},""expected_prompt"":{""$ref"":""#/$defs/Prompt""},""zones"":{""items"":{""$ref"":""#/$defs/ZoneFact""},""maxItems"":256,""title"":""Zones"",""type"":""array""}},""required"":[""turn"",""phase"",""player_lp"",""opponent_lp"",""chain"",""expected_prompt"",""zones""],""title"":""Checkpoint"",""type"":""object""},""Edge"":{""additionalProperties"":false,""properties"":{""id"":{""maxLength"":64,""minLength"":1,""pattern"":""^[a-z0-9]+(?:-[a-z0-9]+)*$"",""title"":""Id"",""type"":""string""},""source"":{""maxLength"":64,""minLength"":1,""pattern"":""^[a-z0-9]+(?:-[a-z0-9]+)*$"",""title"":""Source"",""type"":""string""},""target"":{""maxLength"":64,""minLength"":1,""pattern"":""^[a-z0-9]+(?:-[a-z0-9]+)*$"",""title"":""Target"",""type"":""string""},""variants"":{""items"":{""maxLength"":64,""minLength"":1,""pattern"":""^[a-z0-9]+(?:-[a-z0-9]+)*$"",""type"":""string""},""maxItems"":64,""minItems"":1,""title"":""Variants"",""type"":""array""},""kind"":{""enum"":[""continuation"",""player_alternative"",""opponent""],""title"":""Kind"",""type"":""string""},""order"":{""maximum"":10000,""minimum"":0,""title"":""Order"",""type"":""integer""},""label"":{""default"":"""",""maxLength"":2000,""title"":""Label"",""type"":""string""}},""required"":[""id"",""source"",""target"",""variants"",""kind"",""order""],""title"":""Edge"",""type"":""object""},""Event"":{""additionalProperties"":false,""properties"":{""kind"":{""enum"":[""summon"",""activate"",""resolve"",""negate"",""move"",""phase"",""other""],""title"":""Kind"",""type"":""string""},""actor"":{""enum"":[""player"",""opponent""],""title"":""Actor"",""type"":""string""},""copy"":{""anyOf"":[{""maxLength"":64,""minLength"":1,""pattern"":""^[a-z0-9]+(?:-[a-z0-9]+)*$"",""type"":""string""},{""type"":""null""}],""default"":null,""title"":""Copy""},""occurrence"":{""maximum"":10000,""minimum"":1,""title"":""Occurrence"",""type"":""integer""}},""required"":[""kind"",""actor"",""occurrence""],""title"":""Event"",""type"":""object""},""Goal"":{""additionalProperties"":false,""properties"":{""id"":{""maxLength"":64,""minLength"":1,""pattern"":""^[a-z0-9]+(?:-[a-z0-9]+)*$"",""title"":""Id"",""type"":""string""},""node"":{""maxLength"":64,""minLength"":1,""pattern"":""^[a-z0-9]+(?:-[a-z0-9]+)*$"",""title"":""Node"",""type"":""string""},""caption"":{""maxLength"":2000,""title"":""Caption"",""type"":""string""},""kind"":{""enum"":[""card_in_zone"",""event"",""life_points""],""title"":""Kind"",""type"":""string""},""value"":{""maxLength"":2000,""title"":""Value"",""type"":""string""},""seat"":{""anyOf"":[{""enum"":[""player"",""opponent""],""type"":""string""},{""type"":""null""}],""default"":null,""title"":""Seat""},""zone"":{""anyOf"":[{""enum"":[""deck"",""extra"",""hand"",""monster"",""spell"",""graveyard"",""banished""],""type"":""string""},{""type"":""null""}],""default"":null,""title"":""Zone""}},""required"":[""id"",""node"",""caption"",""kind"",""value""],""title"":""Goal"",""type"":""object""},""Graph"":{""additionalProperties"":false,""properties"":{""revision"":{""minimum"":1,""title"":""Revision"",""type"":""integer""},""nodes"":{""items"":{""$ref"":""#/$defs/Node""},""maxItems"":512,""minItems"":1,""title"":""Nodes"",""type"":""array""},""edges"":{""items"":{""$ref"":""#/$defs/Edge""},""maxItems"":2048,""title"":""Edges"",""type"":""array""},""variants"":{""items"":{""$ref"":""#/$defs/Variant""},""maxItems"":64,""minItems"":1,""title"":""Variants"",""type"":""array""},""starts"":{""items"":{""$ref"":""#/$defs/Start""},""maxItems"":256,""minItems"":1,""title"":""Starts"",""type"":""array""},""goals"":{""items"":{""$ref"":""#/$defs/Goal""},""maxItems"":512,""title"":""Goals"",""type"":""array""}},""required"":[""revision"",""nodes"",""edges"",""variants"",""starts"",""goals""],""title"":""Graph"",""type"":""object""},""Hint"":{""additionalProperties"":false,""properties"":{""node"":{""maxLength"":64,""minLength"":1,""pattern"":""^[a-z0-9]+(?:-[a-z0-9]+)*$"",""title"":""Node"",""type"":""string""},""prefix"":{""items"":{""maxLength"":64,""minLength"":1,""pattern"":""^[a-z0-9]+(?:-[a-z0-9]+)*$"",""type"":""string""},""maxItems"":512,""title"":""Prefix"",""type"":""array""},""answers"":{""items"":{""maxLength"":2000,""type"":""string""},""maxItems"":64,""title"":""Answers"",""type"":""array""}},""required"":[""node"",""prefix"",""answers""],""title"":""Hint"",""type"":""object""},""Node"":{""additionalProperties"":false,""properties"":{""id"":{""maxLength"":64,""minLength"":1,""pattern"":""^[a-z0-9]+(?:-[a-z0-9]+)*$"",""title"":""Id"",""type"":""string""},""actor"":{""enum"":[""player"",""opponent""],""title"":""Actor"",""type"":""string""},""action"":{""enum"":[""activate"",""summon"",""set"",""pass"",""select"",""phase"",""other""],""title"":""Action"",""type"":""string""},""copy"":{""anyOf"":[{""maxLength"":64,""minLength"":1,""pattern"":""^[a-z0-9]+(?:-[a-z0-9]+)*$"",""type"":""string""},{""type"":""null""}],""default"":null,""title"":""Copy""},""effect"":{""anyOf"":[{""maxLength"":200,""type"":""string""},{""type"":""null""}],""default"":null,""title"":""Effect""},""unresolved"":{""anyOf"":[{""maxLength"":500,""type"":""string""},{""type"":""null""}],""default"":null,""title"":""Unresolved""},""choices"":{""items"":{""maxLength"":64,""minLength"":1,""pattern"":""^[a-z0-9]+(?:-[a-z0-9]+)*$"",""type"":""string""},""maxItems"":64,""title"":""Choices"",""type"":""array""},""from_zone"":{""anyOf"":[{""maxLength"":64,""type"":""string""},{""type"":""null""}],""default"":null,""title"":""From Zone""},""targets"":{""items"":{""maxLength"":64,""minLength"":1,""pattern"":""^[a-z0-9]+(?:-[a-z0-9]+)*$"",""type"":""string""},""maxItems"":64,""title"":""Targets"",""type"":""array""},""costs"":{""items"":{""maxLength"":64,""minLength"":1,""pattern"":""^[a-z0-9]+(?:-[a-z0-9]+)*$"",""type"":""string""},""maxItems"":64,""title"":""Costs"",""type"":""array""},""materials"":{""items"":{""maxLength"":64,""minLength"":1,""pattern"":""^[a-z0-9]+(?:-[a-z0-9]+)*$"",""type"":""string""},""maxItems"":64,""title"":""Materials"",""type"":""array""},""placement"":{""anyOf"":[{""maxLength"":64,""type"":""string""},{""type"":""null""}],""default"":null,""title"":""Placement""},""position"":{""anyOf"":[{""maxLength"":64,""type"":""string""},{""type"":""null""}],""default"":null,""title"":""Position""},""timing"":{""anyOf"":[{""$ref"":""#/$defs/Timing""},{""type"":""null""}],""default"":null},""catalog_locale"":{""anyOf"":[{""maxLength"":32,""type"":""string""},{""type"":""null""}],""default"":null,""title"":""Catalog Locale""},""catalog_revision"":{""anyOf"":[{""maxLength"":128,""type"":""string""},{""type"":""null""}],""default"":null,""title"":""Catalog Revision""},""note"":{""default"":"""",""maxLength"":2000,""title"":""Note"",""type"":""string""},""presentation"":{""additionalProperties"":{""anyOf"":[{""type"":""string""},{""type"":""integer""},{""type"":""number""},{""type"":""boolean""},{""type"":""null""}]},""maxProperties"":32,""title"":""Presentation"",""type"":""object""}},""required"":[""id"",""actor"",""action""],""title"":""Node"",""type"":""object""},""Outcome"":{""additionalProperties"":false,""properties"":{""goal"":{""maxLength"":64,""minLength"":1,""pattern"":""^[a-z0-9]+(?:-[a-z0-9]+)*$"",""title"":""Goal"",""type"":""string""},""achieved"":{""title"":""Achieved"",""type"":""boolean""},""observation"":{""maxLength"":2000,""minLength"":1,""title"":""Observation"",""type"":""string""}},""required"":[""goal"",""achieved"",""observation""],""title"":""Outcome"",""type"":""object""},""PathOutcome"":{""additionalProperties"":false,""properties"":{""result"":{""enum"":[""achieved"",""failed""],""title"":""Result"",""type"":""string""},""summary"":{""maxLength"":2000,""minLength"":1,""title"":""Summary"",""type"":""string""}},""required"":[""result"",""summary""],""title"":""PathOutcome"",""type"":""object""},""Prompt"":{""additionalProperties"":false,""properties"":{""kind"":{""enum"":[""command"",""chain"",""yes_no"",""option"",""cards"",""position"",""place"",""order"",""announce""],""title"":""Kind"",""type"":""string""},""options"":{""items"":{""maxLength"":2000,""type"":""string""},""maxItems"":128,""title"":""Options"",""type"":""array""}},""required"":[""kind"",""options""],""title"":""Prompt"",""type"":""object""},""RecordedDecision"":{""additionalProperties"":false,""properties"":{""id"":{""maxLength"":64,""minLength"":1,""pattern"":""^[a-z0-9]+(?:-[a-z0-9]+)*$"",""title"":""Id"",""type"":""string""},""node"":{""maxLength"":64,""minLength"":1,""pattern"":""^[a-z0-9]+(?:-[a-z0-9]+)*$"",""title"":""Node"",""type"":""string""},""edge"":{""anyOf"":[{""maxLength"":64,""minLength"":1,""pattern"":""^[a-z0-9]+(?:-[a-z0-9]+)*$"",""type"":""string""},{""type"":""null""}],""default"":null,""title"":""Edge""},""actor"":{""enum"":[""player"",""opponent""],""title"":""Actor"",""type"":""string""},""action"":{""enum"":[""activate"",""summon"",""set"",""pass"",""select"",""phase"",""other""],""title"":""Action"",""type"":""string""},""window"":{""$ref"":""#/$defs/Window""},""prompt"":{""$ref"":""#/$defs/Prompt""},""choices"":{""items"":{""$ref"":""#/$defs/Answer""},""maxItems"":64,""minItems"":1,""title"":""Choices"",""type"":""array""},""events"":{""items"":{""$ref"":""#/$defs/Event""},""maxItems"":128,""title"":""Events"",""type"":""array""},""outcomes"":{""items"":{""$ref"":""#/$defs/Outcome""},""maxItems"":128,""title"":""Outcomes"",""type"":""array""},""checkpoint"":{""$ref"":""#/$defs/Checkpoint""}},""required"":[""id"",""node"",""actor"",""action"",""window"",""prompt"",""choices"",""events"",""outcomes"",""checkpoint""],""title"":""RecordedDecision"",""type"":""object""},""RecordedPath"":{""additionalProperties"":false,""properties"":{""variant"":{""maxLength"":64,""minLength"":1,""pattern"":""^[a-z0-9]+(?:-[a-z0-9]+)*$"",""title"":""Variant"",""type"":""string""},""setup"":{""$ref"":""#/$defs/Setup""},""outcome"":{""$ref"":""#/$defs/PathOutcome""},""decisions"":{""items"":{""$ref"":""#/$defs/RecordedDecision""},""maxItems"":2048,""minItems"":1,""title"":""Decisions"",""type"":""array""}},""required"":[""variant"",""setup"",""outcome"",""decisions""],""title"":""RecordedPath"",""type"":""object""},""Recording"":{""additionalProperties"":false,""properties"":{""graph_revision"":{""minimum"":1,""title"":""Graph Revision"",""type"":""integer""},""engine_fingerprint"":{""pattern"":""^[0-9a-f]{64}$"",""title"":""Engine Fingerprint"",""type"":""string""},""paths"":{""items"":{""$ref"":""#/$defs/RecordedPath""},""maxItems"":64,""minItems"":1,""title"":""Paths"",""type"":""array""}},""required"":[""graph_revision"",""engine_fingerprint"",""paths""],""title"":""Recording"",""type"":""object""},""Seat"":{""additionalProperties"":false,""properties"":{""lp"":{""maximum"":999999,""minimum"":1,""title"":""Lp"",""type"":""integer""},""main"":{""items"":{""$ref"":""#/$defs/CardCopy""},""maxItems"":60,""title"":""Main"",""type"":""array""},""extra"":{""items"":{""$ref"":""#/$defs/CardCopy""},""maxItems"":15,""title"":""Extra"",""type"":""array""},""opening"":{""items"":{""maxLength"":64,""minLength"":1,""pattern"":""^[a-z0-9]+(?:-[a-z0-9]+)*$"",""type"":""string""},""maxItems"":60,""title"":""Opening"",""type"":""array""}},""required"":[""lp"",""main"",""extra"",""opening""],""title"":""Seat"",""type"":""object""},""Setup"":{""additionalProperties"":false,""properties"":{""player"":{""$ref"":""#/$defs/Seat""},""opponent"":{""$ref"":""#/$defs/Seat""},""first"":{""enum"":[""player"",""opponent""],""title"":""First"",""type"":""string""},""seed"":{""maximum"":4294967295,""minimum"":0,""title"":""Seed"",""type"":""integer""},""seed_convention"":{""const"":""ocgcore-u32-v1"",""title"":""Seed Convention"",""type"":""string""},""draw_direction"":{""enum"":[""first"",""last""],""title"":""Draw Direction"",""type"":""string""},""draw_count"":{""maximum"":60,""minimum"":0,""title"":""Draw Count"",""type"":""integer""},""rules"":{""maxLength"":2000,""title"":""Rules"",""type"":""string""}},""required"":[""player"",""opponent"",""first"",""seed"",""seed_convention"",""draw_direction"",""draw_count"",""rules""],""title"":""Setup"",""type"":""object""},""Start"":{""additionalProperties"":false,""properties"":{""id"":{""maxLength"":64,""minLength"":1,""pattern"":""^[a-z0-9]+(?:-[a-z0-9]+)*$"",""title"":""Id"",""type"":""string""},""name"":{""maxLength"":2000,""title"":""Name"",""type"":""string""},""node"":{""maxLength"":64,""minLength"":1,""pattern"":""^[a-z0-9]+(?:-[a-z0-9]+)*$"",""title"":""Node"",""type"":""string""},""variant"":{""maxLength"":64,""minLength"":1,""pattern"":""^[a-z0-9]+(?:-[a-z0-9]+)*$"",""title"":""Variant"",""type"":""string""},""prefix"":{""items"":{""maxLength"":64,""minLength"":1,""pattern"":""^[a-z0-9]+(?:-[a-z0-9]+)*$"",""type"":""string""},""maxItems"":2048,""title"":""Prefix"",""type"":""array""},""expected_prompt"":{""anyOf"":[{""$ref"":""#/$defs/Prompt""},{""type"":""null""}],""default"":null}},""required"":[""id"",""name"",""node"",""variant""],""title"":""Start"",""type"":""object""},""Timing"":{""additionalProperties"":false,""properties"":{""after"":{""anyOf"":[{""maxLength"":64,""minLength"":1,""pattern"":""^[a-z0-9]+(?:-[a-z0-9]+)*$"",""type"":""string""},{""type"":""null""}],""default"":null,""title"":""After""},""event"":{""maxLength"":2000,""title"":""Event"",""type"":""string""},""occurrence"":{""maximum"":10000,""minimum"":1,""title"":""Occurrence"",""type"":""integer""},""turn"":{""maximum"":10000,""minimum"":1,""title"":""Turn"",""type"":""integer""},""phase"":{""maxLength"":2000,""title"":""Phase"",""type"":""string""},""chain"":{""maximum"":64,""minimum"":0,""title"":""Chain"",""type"":""integer""}},""required"":[""event"",""occurrence"",""turn"",""phase"",""chain""],""title"":""Timing"",""type"":""object""},""Variant"":{""additionalProperties"":false,""properties"":{""id"":{""maxLength"":64,""minLength"":1,""pattern"":""^[a-z0-9]+(?:-[a-z0-9]+)*$"",""title"":""Id"",""type"":""string""},""name"":{""maxLength"":2000,""title"":""Name"",""type"":""string""},""root"":{""maxLength"":64,""minLength"":1,""pattern"":""^[a-z0-9]+(?:-[a-z0-9]+)*$"",""title"":""Root"",""type"":""string""},""watch_default"":{""default"":false,""title"":""Watch Default"",""type"":""boolean""},""setup"":{""anyOf"":[{""$ref"":""#/$defs/Setup""},{""type"":""null""}],""default"":null}},""required"":[""id"",""name"",""root""],""title"":""Variant"",""type"":""object""},""Window"":{""additionalProperties"":false,""properties"":{""turn"":{""maximum"":10000,""minimum"":1,""title"":""Turn"",""type"":""integer""},""phase"":{""maxLength"":64,""minLength"":1,""title"":""Phase"",""type"":""string""},""after_event"":{""maxLength"":200,""minLength"":1,""title"":""After Event"",""type"":""string""},""occurrence"":{""maximum"":10000,""minimum"":1,""title"":""Occurrence"",""type"":""integer""},""chain"":{""maximum"":64,""minimum"":0,""title"":""Chain"",""type"":""integer""}},""required"":[""turn"",""phase"",""after_event"",""occurrence"",""chain""],""title"":""Window"",""type"":""object""},""ZoneFact"":{""additionalProperties"":false,""properties"":{""copy"":{""maxLength"":64,""minLength"":1,""pattern"":""^[a-z0-9]+(?:-[a-z0-9]+)*$"",""title"":""Copy"",""type"":""string""},""seat"":{""enum"":[""player"",""opponent""],""title"":""Seat"",""type"":""string""},""zone"":{""enum"":[""deck"",""extra"",""hand"",""monster"",""spell"",""graveyard"",""banished""],""title"":""Zone"",""type"":""string""},""position"":{""maxLength"":64,""minLength"":1,""title"":""Position"",""type"":""string""}},""required"":[""copy"",""seat"",""zone"",""position""],""title"":""ZoneFact"",""type"":""object""}},""additionalProperties"":false,""properties"":{""format"":{""const"":""ygolesson"",""title"":""Format"",""type"":""string""},""version"":{""const"":1,""title"":""Version"",""type"":""integer""},""id"":{""maxLength"":64,""minLength"":1,""pattern"":""^[a-z0-9]+(?:-[a-z0-9]+)*$"",""title"":""Id"",""type"":""string""},""revision"":{""minimum"":1,""title"":""Revision"",""type"":""integer""},""title"":{""maxLength"":2000,""title"":""Title"",""type"":""string""},""objective"":{""maxLength"":2000,""title"":""Objective"",""type"":""string""},""provenance"":{""maxLength"":2000,""title"":""Provenance"",""type"":""string""},""status"":{""enum"":[""draft"",""playable""],""title"":""Status"",""type"":""string""},""setup"":{""$ref"":""#/$defs/Setup""},""graph"":{""$ref"":""#/$defs/Graph""},""recording"":{""anyOf"":[{""$ref"":""#/$defs/Recording""},{""type"":""null""}],""default"":null},""hints"":{""items"":{""$ref"":""#/$defs/Hint""},""maxItems"":512,""title"":""Hints"",""type"":""array""}},""required"":[""format"",""version"",""id"",""revision"",""title"",""objective"",""provenance"",""status"",""setup"",""graph""],""title"":""LessonDocument"",""type"":""object""} ");
        public JObject Data { get; }
        private LessonDocument(JObject data) { Data = data; }

        private static bool Conforms(JToken value, JObject schema)
        {
            if (schema["$ref"] != null) return Conforms(value, (JObject)Schema["$defs"][schema["$ref"].ToString().Split('/').Last()]);
            if (schema["anyOf"] is JArray alternatives) return alternatives.Any(s => Conforms(value, (JObject)s));
            if (schema["const"] != null && !JToken.DeepEquals(value, schema["const"])) return false;
            if (schema["enum"] is JArray options && !options.Any(o => JToken.DeepEquals(value, o))) return false;
            string type = (string)schema["type"];
            switch (type)
            {
                case "null": return value.Type == JTokenType.Null;
                case "boolean": return value.Type == JTokenType.Boolean;
                case "string":
                    if (value.Type != JTokenType.String) return false;
                    string str = (string)value;
                    int length = str.Length - str.Count(char.IsLowSurrogate);
                    return (schema["minLength"] == null || length >= (int)schema["minLength"]) && (schema["maxLength"] == null || length <= (int)schema["maxLength"]) && (schema["pattern"] == null || Regex.IsMatch(str, ((string)schema["pattern"]).Replace("$", @"\z")));
                case "integer":
                case "number":
                    if (value.Type != JTokenType.Integer && (type == "integer" || value.Type != JTokenType.Float)) return false;
                    double number = (double)value;
                    return !double.IsNaN(number) && !double.IsInfinity(number) && (schema["minimum"] == null || number >= (double)schema["minimum"]) && (schema["maximum"] == null || number <= (double)schema["maximum"]);
                case "array":
                    if (!(value is JArray array)) return false;
                    return (schema["minItems"] == null || array.Count >= (int)schema["minItems"]) && (schema["maxItems"] == null || array.Count <= (int)schema["maxItems"]) && array.All(v => Conforms(v, (JObject)schema["items"]));
                case "object":
                    if (!(value is JObject obj)) return false;
                    JObject properties = (JObject)schema["properties"] ?? new JObject();
                    if (schema["maxProperties"] != null && obj.Count > (int)schema["maxProperties"]) return false;
                    if (schema["required"] is JArray required && required.Any(k => obj[(string)k] == null)) return false;
                    foreach (JProperty prop in obj.Properties())
                    {
                        if (properties[prop.Name] is JObject propertySchema) { if (!Conforms(prop.Value, propertySchema)) return false; }
                        else if (schema["additionalProperties"]?.Type == JTokenType.Boolean && !(bool)schema["additionalProperties"]) return false;
                        else if (schema["additionalProperties"] is JObject extra && !Conforms(prop.Value, extra)) return false;
                    }
                    return true;
                default: return type == null;
            }
        }
        private static void Require(bool condition) { if (!condition) throw new InvalidDataException("Invalid lesson graph"); }
        private static string S(JToken token, string field) => (string)token[field];
        private static HashSet<string> Ids(IEnumerable<JToken> items)
        {
            var ids = new HashSet<string>();
            foreach (var item in items) Require(ids.Add(S(item, "id")));
            return ids;
        }
        public static LessonDocument Parse(byte[] bytes)
        {
            if (bytes == null || bytes.Length > 1048576) throw new InvalidDataException("Lesson size invalid");
            string text = new UTF8Encoding(false, true).GetString(bytes);
            Require(text.Length == 0 || text[0] != '\uFEFF');
            bool quoted = false;
            for (int i = 0; i < text.Length; i++)
            {
                char c = text[i];
                if (quoted)
                {
                    if (c < 0x20) throw new InvalidDataException("Control in JSON string");
                    if (c == '"') { quoted = false; continue; }
                    if (c == '\\')
                    {
                        if (++i >= text.Length) throw new InvalidDataException("Incomplete escape");
                        char escape = text[i];
                        if (escape == 'u')
                        {
                            if (i + 4 >= text.Length || !Regex.IsMatch(text.Substring(i + 1, 4), @"\A[0-9a-fA-F]{4}\z")) throw new InvalidDataException("Invalid Unicode escape");
                            int code = Convert.ToInt32(text.Substring(i + 1, 4), 16); i += 4;
                            if (code >= 0xD800 && code <= 0xDBFF)
                            {
                                if (i + 6 >= text.Length || text[i + 1] != '\\' || text[i + 2] != 'u' || !Regex.IsMatch(text.Substring(i + 3, 4), @"\A[0-9a-fA-F]{4}\z")) throw new InvalidDataException("Missing low surrogate");
                                int low = Convert.ToInt32(text.Substring(i + 3, 4), 16); Require(low >= 0xDC00 && low <= 0xDFFF); i += 6;
                            }
                            else Require(code < 0xDC00 || code > 0xDFFF);
                        }
                        else if ("\"\\/bfnrt".IndexOf(escape) < 0) throw new InvalidDataException("Invalid escape");
                    }
                    continue;
                }
                if (c > 0x7F || (c < 0x20 && c != '\t' && c != '\n' && c != '\r')) throw new InvalidDataException("Invalid JSON whitespace");
                if (c == '"') { quoted = true; continue; }
                if (c == '\'' || c == '/') throw new InvalidDataException("Invalid JSON");
                if (c == ':') { int previous = i - 1; while (previous >= 0 && char.IsWhiteSpace(text[previous])) previous--; if (previous < 0 || text[previous] != '"') throw new InvalidDataException("Invalid JSON property"); }
                if (char.IsDigit(c) || c == '-')
                {
                    int end = i + 1; while (end < text.Length && !char.IsWhiteSpace(text[end]) && text[end] != ',' && text[end] != ']' && text[end] != '}') end++;
                    if (!Regex.IsMatch(text.Substring(i, end - i), @"^-?(0|[1-9][0-9]*)(\.[0-9]+)?([eE][+-]?[0-9]+)?$")) throw new InvalidDataException("Invalid JSON number");
                    string numberText = text.Substring(i, end - i);
                    if (!numberText.Contains(".") && !numberText.Contains("e") && !numberText.Contains("E")) Require(decimal.Parse(numberText, System.Globalization.CultureInfo.InvariantCulture) <= 9007199254740991m && decimal.Parse(numberText, System.Globalization.CultureInfo.InvariantCulture) >= -9007199254740991m);
                    else { double number; Require(double.TryParse(numberText, System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out number) && !double.IsInfinity(number) && !double.IsNaN(number) && Math.Abs(number) <= 9007199254740991d); }
                    i = end - 1; continue;
                }
                if (c == ',') { int next = i + 1; while (next < text.Length && char.IsWhiteSpace(text[next])) next++; if (next < text.Length && (text[next] == ']' || text[next] == '}')) throw new InvalidDataException("Invalid JSON"); }
            }
            JObject data;
            using (var reader = new JsonTextReader(new StringReader(text)) { MaxDepth = 32, DateParseHandling = DateParseHandling.None })
            {
                data = JObject.Load(reader, new JsonLoadSettings { DuplicatePropertyNameHandling = DuplicatePropertyNameHandling.Error });
                if (reader.Read()) throw new InvalidDataException("Trailing content");
            }
            foreach (JToken token in data.DescendantsAndSelf())
            {
                string value = token is JProperty property ? property.Name : token.Type == JTokenType.String ? (string)token : null;
                if (value == null) continue;
                for (int i = 0; i < value.Length; i++)
                {
                    if (char.IsHighSurrogate(value[i])) { Require(i + 1 < value.Length && char.IsLowSurrogate(value[i + 1])); i++; }
                    else Require(!char.IsLowSurrogate(value[i]));
                }
            }
            if (!Conforms(data, Schema)) throw new InvalidDataException("Invalid lesson schema");
            JToken graph = data["graph"], setup = data["setup"];
            var nodes = ((JArray)graph["nodes"]).ToDictionary(n => S(n, "id"), n => n);
            var variants = ((JArray)graph["variants"]).ToDictionary(v => S(v, "id"), v => v);
            foreach (string name in new[] { "nodes", "edges", "variants", "starts", "goals" }) Ids((JArray)graph[name]);
            var copies = new HashSet<string>();
            var setups = new List<JToken> { setup };
            setups.AddRange(variants.Values.Select(v => v["setup"]).Where(v => v is JObject));
            foreach (JToken currentSetup in setups)
            {
                var local = new HashSet<string>();
                foreach (string seatName in new[] { "player", "opponent" })
                {
                    JToken seat = currentSetup[seatName]; var main = Ids((JArray)seat["main"]);
                    foreach (JToken card in ((JArray)seat["main"]).Concat((JArray)seat["extra"])) { Require(local.Add(S(card,"id"))); copies.Add(S(card,"id")); }
                    var opening = new HashSet<string>(); foreach (JToken card in (JArray)seat["opening"]) Require(opening.Add((string)card) && main.Contains((string)card));
                }
            }
            foreach (JToken node in (JArray)graph["nodes"])
            {
                if (S(node,"action") == "activate") Require(!string.IsNullOrWhiteSpace((string)node["unresolved"]) || (!string.IsNullOrWhiteSpace((string)node["copy"]) && !string.IsNullOrWhiteSpace((string)node["effect"])));
                string copy = (string)node["copy"], after = node["timing"] is JObject timing ? (string)timing["after"] : null;
                Require((copy == null || copies.Contains(copy)) && (after == null || nodes.ContainsKey(after)));
                foreach (string field in new[] { "choices", "targets", "costs", "materials" })
                    foreach (JToken reference in (JArray)(node[field] ?? new JArray())) Require(copies.Contains((string)reference));
            }
            var orders = new HashSet<string>();
            var adjacency = new Dictionary<(string variant, string source), List<JToken>>();
            foreach (string v in variants.Keys) foreach (string n in nodes.Keys) adjacency[(v,n)] = new List<JToken>();
            var unionEdges = nodes.Keys.ToDictionary(n => n, n => new List<JToken>());
            foreach (JToken edge in (JArray)graph["edges"])
            {
                Require(nodes.ContainsKey(S(edge,"source")) && nodes.ContainsKey(S(edge,"target")) && ((JArray)edge["variants"]).All(v => variants.ContainsKey((string)v)));
                unionEdges[S(edge,"source")].Add(edge);
                var edgeVariants = new HashSet<string>();
                foreach (JToken v in (JArray)edge["variants"]) { Require(edgeVariants.Add((string)v) && orders.Add(S(edge,"source") + ":" + (string)v + ":" + edge["order"])); adjacency[((string)v,S(edge,"source"))].Add(edge); }
            }
            foreach (JToken start in (JArray)graph["starts"]) Require(nodes.ContainsKey(S(start,"node")) && variants.ContainsKey(S(start,"variant")));
            foreach (JToken goal in (JArray)graph["goals"])
            {
                Require(nodes.ContainsKey(S(goal,"node")) && !string.IsNullOrWhiteSpace(S(goal,"value")));
                string kind = S(goal,"kind"), value = S(goal,"value");
                if (kind == "life_points") { int lp; Require((string)goal["seat"] != null && Regex.IsMatch(value, @"\A[0-9]+\z") && int.TryParse(value, out lp) && lp <= 999999); }
                if (kind == "event") Require(new[] { "summon", "activate", "resolve", "negate", "move", "phase", "other" }.Contains(value));
                if (kind == "card_in_zone") Require(copies.Contains(value) && (string)goal["seat"] != null && (string)goal["zone"] != null);
            }
            var reachableByVariant = new Dictionary<string, HashSet<string>>();
            foreach (JToken variant in (JArray)graph["variants"])
            {
                string id = S(variant,"id"), root = S(variant,"root");
                Require(nodes.ContainsKey(root));
                var seen = new HashSet<string>(); var active = new HashSet<string>();
                var stack = new Stack<(string id, bool exit)>(); stack.Push((root, false));
                while (stack.Count > 0)
                {
                    var step = stack.Pop();
                    if (step.exit) { active.Remove(step.id); continue; }
                    Require(!active.Contains(step.id));
                    if (!seen.Add(step.id)) continue;
                    active.Add(step.id); stack.Push((step.id, true));
                    var edges = adjacency[(id, step.id)];
                    Require(S(nodes[step.id],"actor") != "opponent" || edges.Count <= 1);
                    foreach (JToken edge in edges) stack.Push((S(edge,"target"), false));
                }
                var reachable = seen;
                JToken effective = variant["setup"] is JObject ? variant["setup"] : setup;
                var allowed = new HashSet<string>(new[] { "player", "opponent" }.SelectMany(seat => ((JArray)effective[seat]["main"]).Concat((JArray)effective[seat]["extra"])).Select(c => S(c,"id")));
                foreach (string nodeId in reachable) { JToken n = nodes[nodeId]; string copy = (string)n["copy"]; Require(copy == null || allowed.Contains(copy)); foreach (string f in new[] { "choices", "targets", "costs", "materials" }) foreach (JToken c in (JArray)(n[f] ?? new JArray())) Require(allowed.Contains((string)c)); }
                reachableByVariant[id] = reachable;
                foreach (JToken start in (JArray)graph["starts"]) if (S(start,"variant") == id) Require(reachable.Contains(S(start,"node")));
            }
            Require(nodes.Keys.All(n => reachableByVariant.Values.Any(r => r.Contains(n))));
            var indegree = nodes.Keys.ToDictionary(n => n, n => 0);
            foreach (JToken edge in (JArray)graph["edges"]) indegree[S(edge,"target")]++;
            var queue = new Queue<string>(indegree.Where(kv => kv.Value == 0).Select(kv => kv.Key));
            int processed = 0;
            while (queue.Count > 0)
            {
                string current = queue.Dequeue(); processed++;
                foreach (JToken edge in unionEdges[current])
                { string target = S(edge,"target"); if (--indegree[target] == 0) queue.Enqueue(target); }
            }
            Require(processed == nodes.Count);
            var timingCache = new Dictionary<(string variant, string predecessor), HashSet<string>>();
            foreach (JToken node in (JArray)graph["nodes"])
            {
                string after = node["timing"] is JObject timing ? (string)timing["after"] : null;
                if (after == null) continue;
                string target = S(node,"id"); bool earlier = false;
                foreach (var variant in reachableByVariant)
                {
                    if (!variant.Value.Contains(after) || !variant.Value.Contains(target) || after == target) continue;
                    var key = (variant.Key, after);
                    if (!timingCache.TryGetValue(key, out var visited))
                    {
                        visited = new HashSet<string> { after }; var pending = new Queue<string>(); pending.Enqueue(after);
                        while (pending.Count > 0)
                        {
                            string current = pending.Dequeue();
                            foreach (JToken edge in adjacency[(variant.Key, current)])
                            { string next = S(edge,"target"); if (visited.Add(next)) pending.Enqueue(next); }
                        }
                        timingCache[key] = visited;
                    }
                    earlier = visited.Contains(target);
                    if (earlier) break;
                }
                Require(earlier);
            }
            JToken recording = data["recording"];
            bool hasRecording = recording != null && recording.Type != JTokenType.Null;
            Require((S(data,"status") == "playable") == hasRecording);
            if (hasRecording)
            {
                Require(JToken.DeepEquals(recording["graph_revision"], graph["revision"]));
                var actual = variants.Keys.ToDictionary(v => v, v => new HashSet<string>());
                var startsMatched = new HashSet<string>(); int work = 0;
                var allEdges = (JArray)graph["edges"];
                foreach (JToken path in (JArray)recording["paths"])
                {
                    string variantId = S(path,"variant"); Require(variants.ContainsKey(variantId));
                    JToken variant = variants[variantId], effective = variant["setup"] is JObject ? variant["setup"] : setup;
                    Require(JToken.DeepEquals(path["setup"], effective));
                    var allowed = new HashSet<string>(new[] { "player", "opponent" }.SelectMany(seat => ((JArray)effective[seat]["main"]).Concat((JArray)effective[seat]["extra"])).Select(c => S(c,"id")));
                    string current = S(variant,"root"); var decisions = (JArray)path["decisions"];
                    Require(S(decisions[0],"node") == current && (string)decisions[0]["edge"] == null);
                    var ids = new HashSet<string>(); var route = new List<string>(); var recordedGoals = new HashSet<string>(); var primaryNodes = new HashSet<string>();
                    foreach (JToken decision in decisions)
                    {
                        work += 1 + ((JArray)decision["choices"]).Count + ((JArray)decision["events"]).Count + ((JArray)decision["outcomes"]).Count;
                        Require(work <= 8192 && ids.Add(S(decision,"id")));
                        string node = S(decision,"node"), edgeId = (string)decision["edge"];
                        if (node != current) { Require(adjacency[(variantId,current)].Any(e => S(e,"target") == node && S(e,"id") == edgeId)); route.Add(edgeId); }
                        else Require(edgeId == null);
                        current = node; Require(nodes.ContainsKey(node) && S(decision,"actor") == S(nodes[node],"actor") && S(decision,"action") == S(nodes[node],"action"));
                        if (primaryNodes.Add(node))
                        {
                            JToken graphNode = nodes[node], primary = decision["choices"][0];
                            string action = S(graphNode,"action"), copy = (string)graphNode["copy"], effect = (string)graphNode["effect"], unresolved = (string)graphNode["unresolved"];
                            bool resolved = (action == "activate" && !string.IsNullOrEmpty(copy) && !string.IsNullOrWhiteSpace(effect)) || (action != "other" && string.IsNullOrWhiteSpace(unresolved));
                            if (resolved) Require(S(primary,"action") == action && (copy == null || (string)primary["copy"] == copy) && (effect == null || (string)primary["effect"] == effect));
                        }
                        foreach (JToken answer in (JArray)decision["choices"])
                        {
                            string copy = (string)answer["copy"]; Require(copy == null || allowed.Contains(copy));
                            foreach (string f in new[] { "targets", "costs", "materials" }) foreach (JToken c in (JArray)(answer[f] ?? new JArray())) Require(allowed.Contains((string)c));
                            if (S(answer,"action") == "activate") Require(copy != null && !string.IsNullOrWhiteSpace((string)answer["effect"]));
                        }
                        foreach (JToken ev in (JArray)decision["events"]) { string copy = (string)ev["copy"]; Require(copy == null || allowed.Contains(copy)); }
                        foreach (JToken fact in (JArray)decision["checkpoint"]["zones"]) Require(allowed.Contains(S(fact,"copy")));
                        foreach (JToken outcome in (JArray)decision["outcomes"]) { string goal = S(outcome,"goal"); Require(((JArray)graph["goals"]).Any(g => S(g,"id") == goal && S(g,"node") == node)); recordedGoals.Add(goal); if (S(path["outcome"],"result") == "achieved") Require((bool)outcome["achieved"]); }
                    }
                    Require(adjacency[(variantId,current)].Count == 0);
                    Require(((JArray)graph["goals"]).Where(g => decisions.Any(d => S(d,"node") == S(g,"node"))).All(g => recordedGoals.Contains(S(g,"id"))));
                    actual[variantId].Add(string.Join("/",route));
                    foreach (JToken start in (JArray)graph["starts"])
                    {
                        var prefix = (JArray)(start["prefix"] ?? new JArray());
                        if (S(start,"variant") == variantId && start["expected_prompt"] is JObject && prefix.Count < decisions.Count && prefix.Select(p => (string)p).SequenceEqual(decisions.Take(prefix.Count).Select(d => S(d,"id"))) && S(decisions[prefix.Count],"node") == S(start,"node") && JToken.DeepEquals(decisions[prefix.Count]["prompt"], start["expected_prompt"])) startsMatched.Add(S(start,"id"));
                    }
                }
                Require(startsMatched.SetEquals(((JArray)graph["starts"]).Select(start => S(start,"id"))));
                foreach (var pair in variants)
                {
                    var expected = new HashSet<string>(); var pending = new Stack<(string node, string route)>(); pending.Push((S(pair.Value,"root"), ""));
                    while (pending.Count > 0)
                    {
                        Require(pending.Count + expected.Count <= 64); var item = pending.Pop();
                        var outgoing = adjacency[(pair.Key,item.node)];
                        if (outgoing.Count == 0) expected.Add(item.route);
                        else foreach (JToken edge in outgoing) pending.Push((S(edge,"target"), item.route == "" ? S(edge,"id") : item.route + "/" + S(edge,"id")));
                    }
                    Require(expected.SetEquals(actual[pair.Key]));
                }
            }
            foreach (JToken hint in (JArray)(data["hints"] ?? new JArray())) { Require(nodes.ContainsKey(S(hint,"node"))); foreach (JToken id in (JArray)hint["prefix"]) Require(nodes.ContainsKey((string)id)); }
            return new LessonDocument(data);
        }
        public byte[] Serialize() => Encoding.UTF8.GetBytes(Data.ToString(Formatting.None));
        public void Save(string path)
        {
            byte[] bytes = Serialize();
            Parse(bytes);
            string full = Path.GetFullPath(path);
            string temp = Path.Combine(Path.GetDirectoryName(full), "." + Path.GetFileName(full) + "." + Guid.NewGuid().ToString("N") + ".tmp");
            try { File.WriteAllBytes(temp, bytes); if (File.Exists(full)) File.Replace(temp, full, null); else File.Move(temp, full); }
            finally { if (File.Exists(temp)) File.Delete(temp); }
        }
    }
}

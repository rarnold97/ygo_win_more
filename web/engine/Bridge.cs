using System.Runtime.InteropServices.JavaScript;
using System.Runtime.Versioning;
using System.Text.Json;
using System.Text.Json.Serialization;
using YGOProbabilityCalculatorBlazor.Models;
using YGOProbabilityCalculatorBlazor.Services.BackgroundCalculation;
using YGOProbabilityCalculatorBlazor.Services.CardEffects;
using YGOProbabilityCalculatorBlazor.Services.DeckImport;
using YGOProbabilityCalculatorBlazor.Services.Interface;
using YGOProbabilityCalculatorBlazor.Services.Session;

namespace Playbook;

[SupportedOSPlatform("browser")]
public static partial class Bridge {
    static readonly JsonSerializerOptions Wire = new() {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        RespectRequiredConstructorParameters = true,
        UnmappedMemberHandling = JsonUnmappedMemberHandling.Disallow,
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
        Converters = { new JsonStringEnumConverter(allowIntegerValues: false) }
    };
    // Only the offline session codec is used, never its JS file picker.
    static readonly SessionService Sessions = new(null!, new YGOProbabilityCalculatorBlazor.Services.Shared.JsonSerializer());
    record Envelope(long Revision, string Action, JsonElement Payload);
    record Entry(string Id, int Copies);
    record Goal(string Id, string CardId, int Min, int Max);
    record Opening(int HandSize, Entry[] Cards, Goal[] Goals);
    record PrepareCard(string Id, int Copies, CardInfo Info);
    record Prepare(PrepareCard[] Cards);
    record Import(string Json);
    record Export(JsonElement Session);
    record Advanced(JsonElement Session, string[] ComboIds, long? WorkUnits = null, CalculationStorageTier StorageTier = CalculationStorageTier.Standard);
    record Upgrade();
    record Pending(long Revision, string Snapshot, string[] Ids, ProbabilityCalculationResult First);
    static Pending? pending;

    static T Decode<T>(JsonElement element) where T : class =>
        element.Deserialize<T>(Wire) ?? throw new JsonException("Missing worker payload.");

    static object Row(string id, string kind, ProbabilityFraction fraction, ProbabilityCalculationResult result,
                      SearchAvailabilityInterval? bounds = null) {
        var contract = result.Contract!;
        var evidence = string.Join(" · ", new[] {
            contract.Reference, contract.Reason, contract.SolverRoute, contract.Proof, result.SearchAvailability?.Detail
        }.Where(value => !string.IsNullOrWhiteSpace(value)));
        return new {
            id, kind, fraction.Numerator, fraction.Denominator, contract.Accuracy, evidence,
            lower = bounds?.Lower, upper = bounds?.Upper
        };
    }

    static ProbabilityCalculationResult Stage(string json) {
        var stage = JsonSerializer.Deserialize(json, CalculationJsonContext.Default.AutomaticFastStage);
        return CalculationResponseReader.Read(stage!.Response, CalculationModel.Fast);
    }

    static CalculationCompletion Failure(Exception error) => error switch {
        ProbabilityCalculationLimitException { Reason: ProbabilityCalculationLimitReason.Work } => CalculationCompletion.WorkLimit,
        ProbabilityCalculationLimitException { Reason: ProbabilityCalculationLimitReason.Storage } => CalculationCompletion.StorageLimit,
        UnsupportedExactCalculationException or NotSupportedException => CalculationCompletion.Unsupported,
        OperationCanceledException => CalculationCompletion.Cancelled,
        ArgumentException or JsonException or OverflowException => CalculationCompletion.InvalidInput,
        _ => CalculationCompletion.Error
    };

    static AutomaticExactOutcome UpgradeOutcome(CalculationCompletion completion) => completion switch {
        CalculationCompletion.Success => AutomaticExactOutcome.Completed,
        CalculationCompletion.WorkLimit => AutomaticExactOutcome.WorkLimit,
        CalculationCompletion.StorageLimit => AutomaticExactOutcome.StorageLimit,
        CalculationCompletion.Unsupported => AutomaticExactOutcome.Unsupported,
        _ => AutomaticExactOutcome.Error
    };

    [JSExport]
    public static string Dispatch(string json) {
        long revision = 0;
        bool upgrading = false;
        CalculationCompletion? fastFailure = null;
        string Reply(string status, object payload) => JsonSerializer.Serialize(new { revision, status, payload }, Wire);
        try {
            var request = JsonSerializer.Deserialize<Envelope>(json, Wire) ?? throw new JsonException("Expected a request.");
            revision = request.Revision;
            if (revision < 0 || revision > 9007199254740991) throw new ArgumentException("Invalid worker revision.");
            var body = request.Payload;
            if (request.Action != "upgrade") pending = null;

            if (request.Action == "opening") {
                var input = Decode<Opening>(body);
                if (input.Cards.Any(c => string.IsNullOrWhiteSpace(c.Id) || c.Copies < 0))
                    throw new ArgumentException("Opening cards need an ID and non-negative copies.");
                var deck = input.Cards.GroupBy(c => c.Id).ToDictionary(g => g.Key, g => g.Sum(c => c.Copies));
                int total = deck.Values.Sum();
                if (input.HandSize < 1 || input.HandSize > total)
                    throw new ArgumentException("Choose a positive hand size within the active Main Deck.");
                if (input.Goals.Any(g => string.IsNullOrWhiteSpace(g.Id) || !deck.ContainsKey(g.CardId)) ||
                    input.Goals.DistinctBy(g => g.Id).Count() != input.Goals.Length)
                    throw new ArgumentException("Each opening goal needs a distinct ID and a known card.");
                // No effect or other identity can distinguish the remaining cards in a single-card goal.
                // Project them to one entry so the solver never enumerates a union across the full deck.
                var rows = new List<object>();
                foreach (var goal in input.Goals) {
                    int copies = deck[goal.CardId];
                    List<Card> cards = [];
                    if (copies > 0) cards.Add(new([], copies, id: "target"));
                    if (total > copies) cards.Add(new([], total - copies, id: "other"));
                    Combo combo = new([], cards: [new("target", goal.Min, goal.Max)]);
                    var snapshot = CalculationSnapshot.Capture(cards, [combo], input.HandSize, [],
                        options: new(Mode: CalculationModel.OpeningHand));
                    var result = CalculationResponseReader.Read(CalculationWorkerExports.Calculate(snapshot.Json), CalculationModel.OpeningHand);
                    rows.Add(Row(goal.Id, "opening", result.Contract!.Fractions!.Combos.Single(), result));
                }
                return Reply("complete", new { rows, completion = CalculationCompletion.Success });
            }

            if (request.Action is "prepare" or "import" or "export") {
                var registry = CardEffectRegistry.Default;
                SessionState state;
                if (request.Action == "prepare" && !body.TryGetProperty("session", out _)) {
                    var input = Decode<Prepare>(body);
                    if (input.Cards.Any(c => string.IsNullOrWhiteSpace(c.Id) || c.Copies < 0 || c.Info.Id <= 0 ||
                        string.IsNullOrWhiteSpace(c.Info.Name)) || input.Cards.DistinctBy(c => c.Id).Count() != input.Cards.Length)
                        throw new ArgumentException("Expected unique entries with valid counts and catalogue identities.");
                    state = new() { HandSize = 5 };
                    foreach (var entry in input.Cards) {
                        var card = new Card(CardPropertyProvider.GetCategories(entry.Info), entry.Copies, entry.Info.Name,
                            id: entry.Id, externalCardId: entry.Info.Id);
                        state.Cards.Add(registry.ApplyCurrent(card, entry.Info));
                    }
                } else {
                    string raw = request.Action == "import" ? Decode<Import>(body).Json : Decode<Export>(body).Session.GetRawText();
                    state = Sessions.LoadSessionAsync(raw).GetAwaiter().GetResult();
                }
                if (state.HandSize < 1 || state.Cards.Any(c => c.Copies < 0))
                    throw new ArgumentException("Invalid session hand size or copy count.");
                var notes = state.Cards.Select(card => {
                    var effect = registry.Describe(card);
                    if (!effect.CanExecute) throw new ArgumentException($"Unsupported effect model for {card.Name}.");
                    return new { card.Id, effect.Summary, effect.Limitations, effect.CanExecute, effect.CanRestore };
                }).ToArray();
                string saved = Sessions.SerializeSession(state);
                using var session = JsonDocument.Parse(saved);
                var properties = request.Action == "prepare"
                    ? CardPropertyProvider.CommonCategories.Select(c => new Dictionary<string, string> {
                        ["Name"] = c.Name, ["Source"] = "Metadata", ["MetadataKey"] = c.MetadataKey!
                    }).ToArray() : null;
                return Reply("ready", new { session = session.RootElement, notes, json = saved, properties });
            }

            ProbabilityCalculationResult answer;
            string[] ids;
            string? warning = null;
            var completion = CalculationCompletion.Success;
            string status = "complete";
            if (request.Action == "advanced") {
                var input = Decode<Advanced>(body);
                var state = Sessions.LoadSessionAsync(input.Session.GetRawText()).GetAwaiter().GetResult();
                if (input.ComboIds.Length != state.Combos.Count || input.ComboIds.Any(string.IsNullOrWhiteSpace) ||
                    input.ComboIds.Distinct().Count() != input.ComboIds.Length)
                    throw new ArgumentException("Provide a unique ID for each combo.");
                ids = input.ComboIds.Where((id, index) => state.Combos[index].Active).ToArray();
                var mode = state.CalculationModel;
                bool progressive = mode == CalculationModel.Fast && state.FastExecutionStrategy == FastExecutionStrategy.Progressive;
                var policy = input.WorkUnits is long units ? new CalculationWorkPolicy(units)
                    : progressive ? CalculationWorkPolicy.ProgressiveFast : CalculationWorkPolicy.Interactive;
                var snapshot = CalculationSnapshot.Capture(state.Cards, state.Combos, state.HandSize, state.ComboGroups ?? [],
                    policy, storagePolicy: CalculationStoragePolicy.ForTier(input.StorageTier),
                    options: new(state.DrawActivationPriority?.ForWorkspace(state.Cards), Mode: mode),
                    categoryDefinitions: state.Categories);
                if (progressive) {
                    try {
                        answer = Stage(CalculationWorkerExports.BeginFast(snapshot.Json));
                        if (answer.Contract!.Accuracy != CalculationAccuracy.Exact) {
                            CalculationResponseReader.ValidatePreliminary(answer);
                            pending = new(revision, snapshot.Json, ids, answer);
                            status = "preliminary";
                        }
                    } catch (Exception ex) when (ex is ProbabilityCalculationLimitException or UnsupportedExactCalculationException) {
                        // Match upstream's retry after a recoverable Fast failure with no preliminary rows.
                        fastFailure = Failure(ex);
                        upgrading = true;
                        answer = Stage(CalculationWorkerExports.UpgradeProgressiveFast(snapshot.Json));
                    }
                } else {
                    string response = mode == CalculationModel.Exact
                        ? CalculationWorkerExports.CalculateInteractiveExact(snapshot.Json)
                        : CalculationWorkerExports.Calculate(snapshot.Json);
                    answer = CalculationResponseReader.Read(response, mode);
                }
            } else if (request.Action == "upgrade") {
                Decode<Upgrade>(body);
                if (pending is not { } job || job.Revision != revision)
                    throw new ArgumentException("No pending calculation for this revision.");
                pending = null;
                ids = job.Ids;
                upgrading = true;
                try {
                    answer = Stage(CalculationWorkerExports.UpgradeProgressiveFast(job.Snapshot));
                    if (answer.Contract!.Accuracy != CalculationAccuracy.Exact)
                        throw new InvalidOperationException("The upgrade did not finish exact counting.");
                } catch (Exception ex) {
                    answer = job.First;
                    completion = Failure(ex);
                    warning = $"Exact upgrade incomplete. {ex.Message}";
                }
            } else {
                throw new ArgumentException("Unknown calculator action.");
            }

            var fractions = answer.Contract!.Fractions!;
            var bounds = answer.SearchAvailability;
            var output = new List<object> { Row("any", "total", fractions.Total, answer, bounds?.Total) };
            for (int i = 0; i < fractions.Combos.Length; ++i)
                output.Add(Row(ids[answer.ComboProbabilities[i].ComboIndex], "combo", fractions.Combos[i], answer,
                    bounds?.Total is null ? null : bounds.Combos[i]));
            for (int i = 0; i < fractions.Groups.Length; ++i)
                output.Add(Row(answer.GroupProbabilities![i].GroupId, "group", fractions.Groups[i], answer,
                    bounds?.Total is null ? null : bounds.Groups[i]));
            return Reply(status, new {
                rows = output, warning, completion, fastFailure,
                automaticExact = upgrading ? UpgradeOutcome(completion) : answer.Contract.AutomaticExact
            });
        } catch (Exception ex) {
            var cause = ex.GetBaseException();
            var failure = Failure(cause);
            return Reply("error", new {
                message = cause.Message, completion = failure, fastFailure,
                automaticExact = upgrading ? UpgradeOutcome(failure) : (AutomaticExactOutcome?)null
            });
        }
    }
}

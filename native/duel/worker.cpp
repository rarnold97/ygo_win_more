#include "ocgapi.h"
#include <cstring>
#include <iostream>
#include <string>
#include <array>
#include <vector>
#include <map>
#include <limits>
#include <cctype>
#include <cerrno>
#include <fcntl.h>
#include <unistd.h>
#include <sys/stat.h>
#include "ocgapi_constants.h"

struct CardRow {
    OCG_CardData data{};
    std::vector<uint16_t> setcodes;
};
struct DuelState {
    std::map<uint32_t, CardRow> cards;
    int root = -1;
    bool failed = false;
    size_t diagnostic_bytes = 0;
};

void diagnostic(DuelState& state, const std::string& text) {
    constexpr size_t limit = 1800;
    if(state.diagnostic_bytes >= limit) return;
    const size_t available = limit - state.diagnostic_bytes;
    std::string clean;
    for(unsigned char c : text) {
        if(clean.size() + 1 >= available || clean.size() >= 511) break;
        clean.push_back(c >= 32 && c < 127 ? static_cast<char>(c) : ' ');
    }
    std::cerr << clean << '\n';
    state.diagnostic_bytes += clean.size() + 1;
}

bool read_array(std::vector<int64_t>& values, size_t max_items) {
    values.clear();
    std::string line;
    for (;;) {
        int c = std::cin.get();
        if(c == EOF) return false;
        if(c == '\n') break;
        if(line.size() >= 65536) return false;
        line.push_back(static_cast<char>(c));
    }
    size_t i = 0;
    auto ws = [&]() { while(i < line.size() && (line[i] == ' ' || line[i] == '\t' || line[i] == '\r')) ++i; };
    ws();
    if(i == line.size() || line[i++] != '[') return false;
    ws();
    if(i < line.size() && line[i] == ']') { ++i; ws(); return i == line.size(); }
    for (;;) {
        ws();
        bool neg = i < line.size() && line[i] == '-';
        if(neg) ++i;
        if(i == line.size() || !std::isdigit(static_cast<unsigned char>(line[i]))) return false;
        if(line[i] == '0' && i + 1 < line.size() && std::isdigit(static_cast<unsigned char>(line[i + 1]))) return false;
        uint64_t value = 0;
        const uint64_t limit = neg ? uint64_t(INT64_MAX) + 1 : uint64_t(INT64_MAX);
        while(i < line.size() && std::isdigit(static_cast<unsigned char>(line[i]))) {
            unsigned digit = static_cast<unsigned>(line[i++] - '0');
            if(value > (limit - digit) / 10) return false;
            value = value * 10 + digit;
        }
        if(values.size() == max_items) return false;
        values.push_back(neg ? (value == uint64_t(INT64_MAX) + 1 ? INT64_MIN : -static_cast<int64_t>(value)) : static_cast<int64_t>(value));
        ws();
        if(i == line.size()) return false;
        char separator = line[i++];
        if(separator == ']') { ws(); return i == line.size(); }
        if(separator != ',') return false;
    }
}

int load_script(DuelState& state, OCG_Duel duel, const char* name) {
    if(!name) { state.failed = true; return 0; }
    std::string filename(name);
    if(filename == "c0.lua") return 0;
    if(filename.empty() || filename.size() > 128 || filename == "." || filename == "..") { state.failed = true; return 0; }
    for(char c : filename) {
        if(!((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c == '_' || c == '-' || c == '.')) {
            state.failed = true; return 0;
        }
    }
    if(filename.size() < 5 || filename.substr(filename.size() - 4) != ".lua" || filename.find("..") != std::string::npos) { state.failed = true; return 0; }
    int fd = openat(state.root, filename.c_str(), O_RDONLY | O_NOFOLLOW);
    if(fd < 0 && errno == ENOENT) {
        int official = openat(state.root, "official", O_RDONLY | O_DIRECTORY | O_NOFOLLOW);
        if(official >= 0) { fd = openat(official, filename.c_str(), O_RDONLY | O_NOFOLLOW); close(official); }
    }
    if(fd < 0 && errno == ENOENT && filename == "proc_unofficial.lua") {
        int directory = openat(state.root, "unofficial", O_RDONLY | O_DIRECTORY | O_NOFOLLOW);
        if(directory >= 0) { fd = openat(directory, filename.c_str(), O_RDONLY | O_NOFOLLOW); close(directory); }
    }
    if(fd < 0) { diagnostic(state, "script open failed: " + filename); state.failed = true; return 0; }
    struct stat st{};
    if(fstat(fd, &st) != 0 || !S_ISREG(st.st_mode) || st.st_size <= 0 || st.st_size > 1048576) { close(fd); state.failed = true; return 0; }
    std::string bytes(static_cast<size_t>(st.st_size), '\0');
    size_t total = 0;
    while(total < bytes.size()) {
        ssize_t n = read(fd, &bytes[total], bytes.size() - total);
        if(n <= 0) { close(fd); state.failed = true; return 0; }
        total += static_cast<size_t>(n);
    }
    close(fd);
    int result = OCG_LoadScript(duel, bytes.data(), static_cast<uint32_t>(bytes.size()), filename.c_str());
    if(result != 1) { diagnostic(state, "script load failed: " + filename); state.failed = true; }
    return result;
}

int run_duel(const char* root) {
    DuelState state;
    state.root = open(root, O_RDONLY | O_DIRECTORY | O_NOFOLLOW);
    if(state.root < 0) { std::cerr << "invalid script root\n"; return 1; }
    std::vector<int64_t> row;
    if(!read_array(row, 10) || row.size() != 10 || row[0] < 0 || row[1] < 0 || row[2] < 0 || row[3] < 0 || row[4] < 0 || row[5] <= 0 || row[5] > UINT32_MAX || row[6] <= 0 || row[6] > UINT32_MAX || row[7] < 0 || row[7] > 1 || row[8] < 0 || row[8] > 1 || row[9] < 1 || row[9] > 256) {
        std::cerr << "invalid duel header\n"; close(state.root); return 1;
    }
    OCG_DuelOptions options{};
    options.flags = static_cast<uint64_t>(row[0]);
    for(size_t i = 0; i < 4; ++i) options.seed[i] = static_cast<uint64_t>(row[i + 1]);
    options.team1.startingLP = static_cast<uint32_t>(row[5]);
    options.team2.startingLP = static_cast<uint32_t>(row[6]);
    options.team1.drawCountPerTurn = static_cast<uint32_t>(row[7]);
    options.team2.drawCountPerTurn = static_cast<uint32_t>(row[8]);
    size_t count = static_cast<size_t>(row[9]);
    for(size_t i = 0; i < count; ++i) {
        if(!read_array(row, 75) || row.size() < 11) { state.failed = true; break; }
        bool valid = row[0] > 0 && row[0] <= UINT32_MAX && row[1] >= 0 && row[1] <= UINT32_MAX;
        for(size_t j : {size_t(2), size_t(4), size_t(8), size_t(9), size_t(10)}) valid = valid && row[j] >= 0 && row[j] <= UINT32_MAX;
        valid = valid && row[3] >= INT32_MIN && row[3] <= UINT32_MAX && row[5] >= 0 && row[6] >= INT32_MIN && row[6] <= INT32_MAX && row[7] >= INT32_MIN && row[7] <= INT32_MAX;
        for(size_t j = 11; j < row.size(); ++j) valid = valid && row[j] > 0 && row[j] <= UINT16_MAX;
        if(!valid || state.cards.count(static_cast<uint32_t>(row[0]))) { state.failed = true; break; }
        auto& card = state.cards[static_cast<uint32_t>(row[0])];
        card.data.code = static_cast<uint32_t>(row[0]); card.data.alias = static_cast<uint32_t>(row[1]);
        card.data.type = static_cast<uint32_t>(row[2]); card.data.level = static_cast<uint32_t>(row[3]);
        card.data.attribute = static_cast<uint32_t>(row[4]); card.data.race = static_cast<uint64_t>(row[5]);
        card.data.attack = static_cast<int32_t>(row[6]); card.data.defense = static_cast<int32_t>(row[7]);
        card.data.lscale = static_cast<uint32_t>(row[8]); card.data.rscale = static_cast<uint32_t>(row[9]); card.data.link_marker = static_cast<uint32_t>(row[10]);
        for(size_t j = 11; j < row.size(); ++j) card.setcodes.push_back(static_cast<uint16_t>(row[j]));
        card.setcodes.push_back(0);
        card.data.setcodes = card.setcodes.data();
    }
    std::array<std::vector<int64_t>, 6> piles;
    for(size_t i = 0; i < piles.size() && !state.failed; ++i) {
        if(!read_array(piles[i], i % 3 == 2 ? 15 : 60)) { state.failed = true; break; }
        for(auto id : piles[i]) if(id <= 0 || id > UINT32_MAX || !state.cards.count(static_cast<uint32_t>(id))) state.failed = true;
    }
    for(size_t player = 0; player < 2 && !state.failed; ++player) {
        if(piles[player * 3].size() != 5 || piles[player * 3 + 1].size() < 35 || piles[player * 3 + 1].size() > 55) { state.failed = true; break; }
        std::map<int64_t, unsigned> copies;
        for(size_t pile = 0; pile < 3; ++pile)
            for(auto id : piles[player * 3 + pile]) if(++copies[id] > 3) state.failed = true;
    }
    if(state.failed) { std::cerr << "invalid card data or piles\n"; close(state.root); return 1; }
    options.cardReader = [](void* payload, uint32_t code, OCG_CardData* data) {
        auto& s = *static_cast<DuelState*>(payload);
        if(code == 0) { *data = {}; return; }
        auto found = s.cards.find(code);
        if(found == s.cards.end()) { diagnostic(s, "missing card: " + std::to_string(code)); s.failed = true; *data = {}; return; }
        *data = found->second.data;
    };
    options.payload1 = &state;
    options.scriptReader = [](void* payload, OCG_Duel duel, const char* name) -> int { return load_script(*static_cast<DuelState*>(payload), duel, name); };
    options.payload2 = &state;
    options.logHandler = [](void* payload, const char* message, int type) {
        auto& s = *static_cast<DuelState*>(payload);
        std::string text;
        if(message) for(size_t i = 0; i < 400 && message[i]; ++i) text.push_back(message[i]);
        diagnostic(s, "core log " + std::to_string(type) + ": " + text);
        if(type == OCG_LOG_TYPE_ERROR) s.failed = true;
    };
    options.payload3 = &state;
    options.enableUnsafeLibraries = 0;
    OCG_Duel duel = nullptr;
    if(OCG_CreateDuel(&duel, &options) != OCG_DUEL_CREATION_SUCCESS || !duel) { std::cerr << "duel creation failed\n"; close(state.root); return 1; }
    const char* bootstrap = "load=nil; loadfile=nil; dofile=nil; package=nil; require=nil; io=nil; os=nil; debug=nil";
    if(OCG_LoadScript(duel, bootstrap, static_cast<uint32_t>(std::strlen(bootstrap)), "trusted-bootstrap") != 1 || !load_script(state, duel, "constant.lua") || !load_script(state, duel, "utility.lua")) state.failed = true;
    for(size_t p = 0; p < 2 && !state.failed; ++p) {
        for(size_t pile = 0; pile < 3; ++pile) {
            uint32_t loc = pile == 0 ? LOCATION_HAND : pile == 1 ? LOCATION_DECK : LOCATION_EXTRA;
            for(auto id : piles[p * 3 + pile]) {
                OCG_NewCardInfo info{};
                info.team = static_cast<uint8_t>(p); info.con = static_cast<uint8_t>(p);
                info.code = static_cast<uint32_t>(id); info.loc = loc; info.pos = POS_FACEDOWN_DEFENSE;
                OCG_DuelNewCard(duel, &info);
                if(state.failed) break;
            }
        }
    }
    for(size_t player = 0; player < 2 && !state.failed; ++player) {
        const auto& hand = piles[player * 3];
        const auto& deck = piles[player * 3 + 1];
        if(OCG_DuelQueryCount(duel, static_cast<uint8_t>(player), LOCATION_HAND) != hand.size() ||
           OCG_DuelQueryCount(duel, static_cast<uint8_t>(player), LOCATION_DECK) != deck.size()) {
            diagnostic(state, "initial pile count mismatch");
            state.failed = true;
            break;
        }
        for(size_t i = 0; i <= hand.size(); ++i) {
            OCG_QueryInfo query{};
            query.flags = QUERY_CODE;
            query.con = static_cast<uint8_t>(player);
            query.loc = i < hand.size() ? LOCATION_HAND : LOCATION_DECK;
            query.seq = static_cast<uint32_t>(i < hand.size() ? i : deck.size() - 1);
            const uint32_t expected = static_cast<uint32_t>(i < hand.size() ? hand[i] : deck.back());
            uint32_t length = 0;
            const auto* result = static_cast<const unsigned char*>(OCG_DuelQuery(duel, &length, &query));
            uint16_t field_size = 0, public_size = 0, end_size = 0;
            uint32_t field = 0, code = 0, public_field = 0, end = 0;
            if(result && length == 23) {
                std::memcpy(&field_size, result, 2);
                std::memcpy(&field, result + 2, 4);
                std::memcpy(&code, result + 6, 4);
                std::memcpy(&public_size, result + 10, 2);
                std::memcpy(&public_field, result + 12, 4);
                std::memcpy(&end_size, result + 17, 2);
                std::memcpy(&end, result + 19, 4);
            }
            if(!result || length != 23 || field_size != 8 || field != QUERY_CODE || code != expected || public_size != 5 || public_field != QUERY_IS_PUBLIC || result[16] > 1 || end_size != 4 || end != QUERY_END || state.failed) {
                diagnostic(state, "initial query mismatch player=" + std::to_string(player) + " pile=" + (i < hand.size() ? "hand" : "deck") + " index=" + std::to_string(query.seq) + " length=" + std::to_string(length) + " code_matches=" + std::to_string(code == expected));
                state.failed = true;
                break;
            }
        }
    }
    if(!state.failed) OCG_StartDuel(duel);
    while(!state.failed) {
        int status = OCG_DUEL_STATUS_CONTINUE;
        std::string hex;
        bool turn_boundary = false;
        static const char digits[] = "0123456789abcdef";
        for(unsigned steps = 0; status == OCG_DUEL_STATUS_CONTINUE && steps < 10000; ++steps) {
            status = OCG_DuelProcess(duel);
            uint32_t length = 0;
            const auto* bytes = static_cast<const unsigned char*>(OCG_DuelGetMessage(duel, &length));
            if(state.failed || (length && !bytes) || length > 1048576 || hex.size() + size_t(length) * 2 > 2097152) { state.failed = true; break; }
            uint32_t offset = 0;
            while(offset < length) {
                if(length - offset < 4) { diagnostic(state, "truncated core frame header"); state.failed = true; break; }
                uint32_t size = uint32_t(bytes[offset]) | (uint32_t(bytes[offset + 1]) << 8) | (uint32_t(bytes[offset + 2]) << 16) | (uint32_t(bytes[offset + 3]) << 24);
                if(size == 0 || size > length - offset - 4) { diagnostic(state, "invalid core frame length"); state.failed = true; break; }
                uint8_t message = bytes[offset + 4];
                if(message == MSG_RETRY) { diagnostic(state, "core rejected response (MSG_RETRY)"); state.failed = true; break; }
                if(message == MSG_NEW_TURN && (size != 2 || bytes[offset + 5] > 1)) { diagnostic(state, "invalid new-turn frame"); state.failed = true; break; }
                uint32_t end = offset + 4 + size;
                for(uint32_t i = offset; i < end; ++i) { hex.push_back(digits[bytes[i] >> 4]); hex.push_back(digits[bytes[i] & 15]); }
                if(message == MSG_NEW_TURN && bytes[offset + 5] == 1) { turn_boundary = true; break; }
                offset = end;
            }
            if(state.failed || turn_boundary) break;
            if(status != OCG_DUEL_STATUS_CONTINUE && status != OCG_DUEL_STATUS_AWAITING && status != OCG_DUEL_STATUS_END) { diagnostic(state, "invalid core process status"); state.failed = true; break; }
        }
        if(state.failed || (!turn_boundary && status == OCG_DUEL_STATUS_CONTINUE)) { if(!state.failed) diagnostic(state, "core processing step limit exceeded"); state.failed = true; break; }
        std::cout << "{\"status\":" << (turn_boundary ? OCG_DUEL_STATUS_END : status) << ",\"message\":\"" << hex << "\"}" << std::endl;
        if(turn_boundary || status == OCG_DUEL_STATUS_END) break;
        if(!read_array(row, 1024) || row.empty()) { diagnostic(state, "invalid response: expected nonempty byte array"); state.failed = true; break; }
        std::vector<unsigned char> response;
        for(auto value : row) { if(value < 0 || value > 255) { diagnostic(state, "invalid response: byte out of range"); state.failed = true; break; } response.push_back(static_cast<unsigned char>(value)); }
        if(!state.failed) OCG_DuelSetResponse(duel, response.data(), static_cast<uint32_t>(response.size()));
    }
    OCG_DestroyDuel(duel);
    close(state.root);
    if(state.failed) { std::cerr << "duel failed or invalid response\n"; return 1; }
    return 0;
}

struct Logs { unsigned count = 0; int type = -1; };

int main(int argc, char** argv) {
    if(argc == 3 && std::string(argv[1]) == "--duel") {
        int major = 0, minor = 0;
        OCG_GetVersion(&major, &minor);
        if(major != 11 || minor != 0) { std::cerr << "Unsupported core version\n"; return 1; }
        return run_duel(argv[2]);
    }
    if(argc != 2 || std::string(argv[1]) != "--self-test") {
        std::cerr << "Only --self-test is supported\n";
        return 2;
    }
    int major = 0, minor = 0;
    OCG_GetVersion(&major, &minor);
    if(major != 11 || minor != 0) {
        std::cerr << "Unsupported core version\n";
        return 1;
    }
    Logs logs;
    OCG_DuelOptions options{};
    options.seed[0] = 1;
    options.cardReader = [](void*, uint32_t, OCG_CardData*) {};
    options.scriptReader = [](void*, OCG_Duel, const char*) -> int { return 0; };
    options.logHandler = [](void* payload, const char*, int type) {
        auto* state = static_cast<Logs*>(payload);
        ++state->count;
        state->type = type;
    };
    options.payload3 = &logs;
    options.enableUnsafeLibraries = 0;
    OCG_Duel duel = nullptr;
    if(OCG_CreateDuel(&duel, &options) != OCG_DUEL_CREATION_SUCCESS || !duel) {
        std::cerr << "OCG_CreateDuel failed\n";
        return 1;
    }
    const char* bootstrap = "load=nil; loadfile=nil; dofile=nil; package=nil; require=nil; io=nil; os=nil; debug=nil";
    bool ok = OCG_LoadScript(duel, bootstrap, static_cast<uint32_t>(std::strlen(bootstrap)), "trusted-bootstrap") == 1 && logs.count == 0;
    const char* nil_check = "assert(load == nil and loadfile == nil and dofile == nil and package == nil and require == nil and io == nil and os == nil and debug == nil)";
    if(OCG_LoadScript(duel, nil_check, static_cast<uint32_t>(std::strlen(nil_check)), "restricted-nil-check") != 1 || logs.count != 0) {
        std::cerr << "Restricted globals are not nil\\n";
        ok = false;
    }
    const char* probes[] = {"load()", "loadfile()", "dofile()", "package.loadlib()", "require()", "io.open()", "os.execute()", "debug.getregistry()"};
    for(const char* probe : probes) {
        unsigned before = logs.count;
        int result = OCG_LoadScript(duel, probe, static_cast<uint32_t>(std::strlen(probe)), "restricted-probe");
        if(result != 0 || logs.count != before + 1 || logs.type != OCG_LOG_TYPE_ERROR) {
            std::cerr << "Restriction probe failed: " << probe << "\n";
            ok = false;
        }
    }
    OCG_DestroyDuel(duel);
    if(!ok) return 1;
    std::cout << "Core 11.0 initialized; 8 restricted-library probes rejected\n";
    return 0;
}

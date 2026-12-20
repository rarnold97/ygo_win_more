// Omega datas.type values for the offline example when the full database is absent.
export const demoTypes: Record<string, number> = {
  "Toon Bookmark": 0x2,
  "Called by the Grave": 0x10002,
  "Toon Kingdom": 0x80002,
  "Toon Table of Contents": 0x2,
  "Toon Gemini Elf": 0x400021,
  "Ash Blossom & Joyous Spring": 0x1021,
  "Toon Terror": 0x100004,
};

export function cardFrame(type: number) {
  const base =
    type & 2
      ? "Spell"
      : type & 4
        ? "Trap"
        : type & 0x4000000
          ? "Link"
          : type & 0x800000
            ? "Xyz"
            : type & 0x2000
              ? "Synchro"
              : type & 0x40
                ? "Fusion"
                : type & 0x80
                  ? "Ritual"
                  : type & 0x4000
                    ? "Token"
                    : type & 0x10
                      ? "Normal"
                      : type & 1
                        ? "Effect"
                        : "Unknown";
  return type & 0x1000000 ? base + " Pendulum" : base;
}

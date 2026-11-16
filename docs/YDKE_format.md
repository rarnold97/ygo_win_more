The YDKE format (Yu-Gi-Oh! Deck Encoded) is a URL-based standard used by popular online simulators and platforms like DuelingBook and YGOPRODeck to compress and share Yu-Gi-Oh! decklists into a single, web-friendly string.
Unlike standard text-based .ydk files, YDKE encodes the list using Base64 binary encoding, breaking the data down into the Main Deck, Extra Deck, and Side Deck.

Structure of a YDKE URL

A typical YDKE URL adheres to the following layout:
text
ydke://[Main_Deck_Base64]![Extra_Deck_Base64]![Side_Deck_Base64]!
Use code with caution.
• Protocol prefix: Always begins with ydke://.
• Separators: The exclamation mark (!) serves as a delimiter separating the three distinct decks.
• Trailing delimiter: The string must always end with a final exclamation mark (!).

The Encoding Mechanism

To parse or generate a YDKE string manually or programmatically, follow these exact data conversion steps:
1. Collect Card IDs (Passcodes): Gather the numeric card passcodes (not necessarily eight displayed digits) for every card in the specific deck category (e.g., 89631139 for Blue-Eyes White Dragon).
2. Convert to 32-bit Integers: Treat each passcode as a standard 32-bit integer (unsigned uint32, range 0–4294967295).
3. Write to Little-Endian Binary: Convert the sequence of integers into a continuous raw byte array using Little-Endian byte ordering. Every single card occupies exactly 4 bytes.
4. Base64 Encode: Encode that raw byte array into a standard Base64 string.
5. Concatenate: Insert the resulting Base64 chunks into the URL format, placing empty strings (empty Base64 sections; `==` alone is invalid Base64) if a section like the Side Deck is completely empty.

Structural Byte Example

If your Main Deck consists of just two cards with passcodes 26077387 and 37351133:
• 26077387 in hex (Little-Endian) → CB E8 8D 01
• 37351133 in hex (Little-Endian) → DD EE 39 02
• Concatenated Byte Stream → CB E8 8D 01 DD EE 39 02
• Base64 encoded result → y+iNAd3uOQI=

Open-Source Implementations & Parsers

If you are writing a script or application to handle these URLs, you do not need to write the byte conversions from scratch. You can reference or use existing open-source libraries:
• Rust: The Satellaa/ydke_parser library on GitHub handles native parsing and serialization directly into structured objects.
• JavaScript/TypeScript: Web-based applications like the Yeet195/DeckParser repository showcase how to decode YDKE strings into clean JSON outputs directly inside a browser environment.
Would you like help writing a Python or JavaScript script to automate encoding/decoding your .ydk files into ydke:// URLs?

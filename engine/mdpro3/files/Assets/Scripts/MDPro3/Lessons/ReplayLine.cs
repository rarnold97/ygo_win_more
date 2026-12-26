using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using Newtonsoft.Json.Linq;

namespace MDPro3.Lessons
{
    // Compile a bounded, linear observation into stock presentation messages.
    // Imported files cannot provide raw messages or submit rules-engine answers.
    public sealed class ReplayLine
    {
        public const string Rules = "duelingbook-replay-v1";
        public readonly List<byte[]> Opening = new List<byte[]>();
        public readonly List<byte[]> Steps = new List<byte[]>();
        public readonly JArray Nodes;

        static int Number(JToken p, string key, int low, int high)
        {
            if (p?[key]?.Type != JTokenType.Integer || (long)p[key] < low || (long)p[key] > high)
                throw new InvalidDataException("Invalid replay " + key);
            return (int)p[key];
        }

        public ReplayLine(LessonDocument document)
        {
            var data = document.Data;
            var graph = data["graph"];
            Nodes = (JArray)graph["nodes"];
            var edges = (JArray)graph["edges"];
            if ((string)data["setup"]["rules"] != Rules || (string)data["status"] != "draft" ||
                graph["variants"].Count() != 1 || (string)graph["variants"][0]["root"] != (string)Nodes[0]["id"] ||
                edges.Count != Nodes.Count - 1)
                throw new InvalidDataException("Expected one recorded replay line.");
            var first = Nodes[0]["presentation"];
            var hand = Number(first, "hand", 0, 6);
            // Piece numbers are stable within one game. Pile indices change after moves.
            var field = new Dictionary<int,(int side,int zone,int slot,int pos)>();
            using var stream = new MemoryStream();
            using var w = new BinaryWriter(stream);
            w.Write((byte)162); w.Write((byte)4);
            for (int s = 0; s < 2; s++)
            {
                int deck = Number(first,"deck"+s,0,60-hand), extra = Number(first,"extra"+s,0,15);
                w.Write((int)data["setup"][s == 0 ? "player" : "opponent"]["lp"]);
                w.Write(new byte[15]);
                w.Write((byte)deck); w.Write((byte)hand); w.Write(new byte[2]);
                w.Write((byte)extra); w.Write((byte)0);
                for (int i=0; i<hand; i++) field.Add(s*100+i,(s,2,i,2));
                for (int i=0; i<deck; i++) field.Add(s*100+hand+i,(s,1,deck-1-i,2));
                for (int i=0; i<extra; i++) field.Add(s*100+60+i,(s,64,i,2));
            }
            w.Write((byte)0);
            Opening.Add(stream.ToArray());
            stream.SetLength(0);
            w.Write(new byte[]{6,0,2});
            for (int i=0; i<hand; i++)
            {
                if (first["card"+i] == null) continue;
                w.Write(16); w.Write(3); // QUERY_CODE | QUERY_POSITION
                w.Write(Number(first,"card"+i,1,999999999));
                w.Write(new byte[]{0,2,(byte)i,1});
                field[i]=(0,2,i,1);
            }
            if (stream.Length > 3) Opening.Add(stream.ToArray());

            for (int i=0; i<Nodes.Count; i++)
            {
                if (i>0 && ((string)edges[i-1]["source"] != (string)Nodes[i-1]["id"] || (string)edges[i-1]["target"] != (string)Nodes[i]["id"]))
                    throw new InvalidDataException("Replay steps out of order.");
                stream.SetLength(0);
                var p = Nodes[i]["presentation"];
                if (p?["play"]?.Type != JTokenType.String) throw new InvalidDataException("Missing replay action.");
                byte actor = (byte)((string)Nodes[i]["actor"] == "player" ? 0 : 1);
                if ((string)p["play"] == "Start turn") w.Write(new byte[]{40,actor});
                else if (p["phase"] != null)
                {
                    int phase = Number(p,"phase",1,512);
                    if (!new[]{1,2,4,8,256,512}.Contains(phase)) throw new InvalidDataException("Invalid phase.");
                    w.Write((byte)41); w.Write((ushort)phase);
                }
                else if (p["life"] != null)
                {
                    w.Write((byte)94); w.Write(actor); w.Write(Number(p,"life",0,999999));
                }
                else if (p["to"] != null)
                {
                    int piece = Number(p,"piece",0,174), side = Number(p,"side",0,1);
                    if (!field.TryGetValue(piece,out var from)) throw new InvalidDataException("Unknown replay piece.");
                    int zone = (string)p["to"] switch {
                        "deck"=>1, "hand"=>2, "monster"=>4, "spell"=>8, "grave"=>16, "banished"=>32, "extra"=>64,
                        _=>throw new InvalidDataException("Invalid destination.") };
                    int pos = Number(p,"position",1,8);
                    if (pos!=1 && pos!=2 && pos!=4 && pos!=8) throw new InvalidDataException("Invalid position.");
                    if (zone==1 || zone==64 || zone==2 && side==1) pos=2;
                    int code = (pos & 10)!=0 || p["code"]==null ? 0 : Number(p,"code",1,999999999);
                    field.Remove(piece);
                    if (from.zone!=4 && from.zone!=8)
                        foreach (int k in field.Keys.ToArray())
                        {
                            var other = field[k];
                            if (other.side==from.side && other.zone==from.zone && other.slot>from.slot)
                                field[k]=(other.side,other.zone,other.slot-1,other.pos);
                        }
                    var dest = field.Values.Where(c=>c.side==side && c.zone==zone);
                    int slot = zone==4 || zone==8 ? Number(p,"slot",0,zone==4?6:5) : dest.Count();
                    if (dest.Any(c=>c.slot==slot)) throw new InvalidDataException("Occupied replay zone.");
                    field.Add(piece,(side,zone,slot,pos));
                    bool rotate = from.side==side && from.zone==zone && from.slot==slot && (zone==4 || zone==8);
                    w.Write((byte)(rotate?53:50)); w.Write(code);
                    w.Write(new byte[]{(byte)from.side,(byte)from.zone,(byte)from.slot,(byte)from.pos});
                    if (rotate) w.Write((byte)pos);
                    else
                    {
                        w.Write(new byte[]{(byte)side,(byte)zone,(byte)slot,(byte)pos});
                        w.Write(0);
                    }
                }
                Steps.Add(stream.ToArray());
            }
        }
    }
}

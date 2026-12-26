using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using Newtonsoft.Json.Linq;

namespace MDPro3.Lessons
{
    public sealed class LessonTracker
    {
        sealed class Copy { public string Id; public int Code, Seat, Location, Sequence, Position; }
        readonly List<Copy> copies = new List<Copy>();
        public LessonTracker(LessonDocument document)
        {
            if (document == null) throw new ArgumentNullException(nameof(document));
            JToken setup = document.Data["setup"];
            for (int seat = 0; seat < 2; seat++)
            {
                JToken data = setup[seat == 0 ? "player" : "opponent"];
                var opening = data["opening"].Select(x => (string)x).ToList();
                var main = data["main"].ToDictionary(x => (string)x["id"]);
                for (int i = 0; i < opening.Count; i++) copies.Add(new Copy { Id = opening[i], Code = (int)main[opening[i]]["passcode"], Seat = seat, Location = 2, Sequence = i, Position = 8 });
                int seq = 0;
                foreach (JToken card in data["main"].Reverse()) if (!opening.Contains((string)card["id"])) copies.Add(new Copy { Id = (string)card["id"], Code = (int)card["passcode"], Seat = seat, Location = 1, Sequence = seq++, Position = 8 });
                seq = 0;
                foreach (JToken card in data["extra"]) copies.Add(new Copy { Id = (string)card["id"], Code = (int)card["passcode"], Seat = seat, Location = 64, Sequence = seq++, Position = 8 });
            }
        }
        public string Find(int seat, int location, int sequence)
        {
            Copy card = copies.SingleOrDefault(c => c.Seat == seat && c.Location == location && c.Sequence == sequence);
            if (card == null) throw new InvalidDataException($"Untracked card at {seat}/{location}/{sequence}");
            return card.Id;
        }
        public void Move(int oldSeat, int oldLocation, int oldSequence, int newSeat, int newLocation, int newSequence, int position = 0)
        {
            if ((oldSeat != 0 && oldSeat != 1) || (newSeat != 0 && newSeat != 1) || !new[] {1,2,4,8,16,32,64}.Contains(oldLocation) || !new[] {1,2,4,8,16,32,64}.Contains(newLocation) || oldSequence < 0 || newSequence < 0 || !new[] {1,2,4,5,8,10}.Contains(position)) throw new InvalidDataException("Unsupported card movement");
            Copy card = copies.SingleOrDefault(c => c.Seat == oldSeat && c.Location == oldLocation && c.Sequence == oldSequence);
            if (card == null) throw new InvalidDataException("Untracked card movement");
            bool oldStack = oldLocation == 1 || oldLocation == 2 || oldLocation == 16 || oldLocation == 32 || oldLocation == 64;
            bool newStack = newLocation == 1 || newLocation == 2 || newLocation == 16 || newLocation == 32 || newLocation == 64;
            int count = copies.Count(c => c != card && c.Seat == newSeat && c.Location == newLocation);
            if (newStack && newSequence > count) throw new InvalidDataException("Invalid destination sequence");
            if (!newStack && (newSequence > 6 || copies.Any(c => c != card && c.Seat == newSeat && c.Location == newLocation && c.Sequence == newSequence))) throw new InvalidDataException("Occupied or invalid field slot");
            if (oldStack) foreach (Copy c in copies) if (c != card && c.Seat == oldSeat && c.Location == oldLocation && c.Sequence > oldSequence) c.Sequence--;
            if (newStack) foreach (Copy c in copies) if (c != card && c.Seat == newSeat && c.Location == newLocation && c.Sequence >= newSequence) c.Sequence++;
            card.Seat = newSeat; card.Location = newLocation; card.Sequence = newSequence; card.Position = position;
        }
        public int OpponentHandCount => copies.Count(c => c.Seat == 1 && c.Location == 2);
        public LessonCard[] VisibleCards()
        {
            return copies.Where(c => (c.Seat == 0 && c.Location == 2) || ((c.Location == 4 || c.Location == 8 || c.Location == 16 || c.Location == 32) && (c.Position & 5) != 0))
                .Select(c => new LessonCard { Passcode = c.Code, Name = c.Id, Seat = c.Seat, Sequence = c.Sequence, Zone = c.Location == 2 ? "hand" : c.Location == 4 ? "monster" : c.Location == 8 ? "spell" : c.Location == 16 ? "grave" : "banished", Position = c.Position == 1 ? "faceup_attack" : c.Position == 4 ? "faceup_defense" : "facedown" }).ToArray();
        }
    }
}

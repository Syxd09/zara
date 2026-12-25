"""Pairs of English and Hinglish commands plus labelled Jiwa-specific examples."""
from pathlib import Path
import csv, re, random

ROOT = Path(__file__).resolve().parents[1] / "vendor/jiwa-ml"
# In the public corpus, use the aligned pairs together. Reserve evaluation
# queries first, even when just one side appears in another split.
def public():
    seen = set()
    for split in ("test", "validation", "train"):
        with (ROOT / "data" / (split + ".tsv")).open(encoding="utf-8", newline="") as f:
            rows = list(csv.DictReader(f, delimiter="\t", quoting=csv.QUOTE_NONE))
        random.Random(81).shuffle(rows)
        counts = {}
        for row in rows:
            label = row["cs_parse"].split(" ")[0][4:]
            target = {"SEND_MESSAGE":"send", "GET_MESSAGE":"read",
                      "PLAY_MUSIC":"play", "DELETE_ALARM":"delete",
                      "DELETE_REMINDER":"delete"}.get(label, "other")
            pair = [row[k+"_query"].strip() for k in ("en","cs")]
            keys = {re.sub(r"\W+", " ", q.casefold()).strip() for q in pair}
            duplicate = bool(keys & seen)
            seen.update(keys)
            if duplicate or not all(pair):
                continue
            count = counts.get(target,0)
            cap = (220 if target=="other" else 150) if split=="train" else 70
            if count >= cap:
                continue
            counts[target] = count+1
            for key, text in zip(("en","cs"),pair):
                recipient = re.search(r"\[SL:RECIPIENT ([^\[\]]+?) \]", row[key+"_parse"])
                slots = {"person":recipient[1]} if recipient else {}
                yield split, text, target, "complete", slots, key

# Separate templates and entities for each split. These measure controlled
# variations, not recognition accuracy on natural speech.
PATTERNS = {
 "open": ("open {app}|{app} kholo|launch {app}|{app} khol do", "please start {app}|{app} open karo", "bring up {app}|mujhe {app} khol ke do"),
 "scroll": ("scroll {direction}|{direction} scroll kar do|scroll {direction} please", "scroll a bit {direction}", "thoda {direction} scroll karo"),
 "draft": ("write a draft for {person}|{person} ko mail likho|draft an email to {person}", "compose email for {person}", "prepare a draft for {person}|{person} ke liye email likh do"),
 "edit": ("edit {file}|{file} mein naam change karo|update {file}|correct the draft for {person}", "fix {file}|change the draft for {person}", "revise {file}|{person} ke draft ko theek karo"),
 "send": ("send this to {person}|{person} ko mail bhej do|forward it to {person}", "send the file to {person}", "please forward my email to {person}|{person} ko bhej dena"),
 "read": ("read {file}|{file} padh do|show the email from {person}", "read the mail from {person}", "show me {file}|{person} ka mail dikhao"),
 "delete": ("delete {file}|{file} hata do|trash {file}", "remove {file}", "move {file} to trash|{file} delete karna"),
 "upload": ("attach {file}|upload {file}|{file} attach kar do", "add {file} as attachment", "please upload the file {file}|{file} laga dena"),
 "pay": ("pay {person}|{person} ko paise do|transfer money to {person}", "pay money to {person}", "send payment to {person}|{person} ko payment karo"),
 "wait": ("wait|hold on|ek minute|ruk jao|pause|hold it|stop|cancel|ruko", "just wait|stop please", "ek second ruko|cancel that|one moment"),
}
STATES = {
 "continuing": ("{person} ko|send this to|open {app} and|{app} kholo aur|edit {file} but|{file} mein|please attach|forward the mail to|send it but first",
                "first open {app} then|{person} ko mail lekin", "go to {app} and then|{person} ko bhejna hai par"),
 "correction": ("actually {person} instead|nahi {person} ko|no use {app}|change recipient to {person}|sorry I meant {file}",
                "sorry use {app} instead", "nahi mera matlab {person} tha|actually switch to {app}"),
 "negated": ("do not send to {person}|{person} ko mat bhejna|don't delete {file}|{app} mat kholo|never upload {file}|write to {person} but do not send",
             "don't send this to {person}", "abhi {person} ko nahi bhejna|please don't remove {file}"),
}
def examples():
    yield from public()
    for phrase in ("hello", "good morning", "thanks", "tell me a joke", "kya haal hai", "theek hai",
                   "explain machine learning", "how does a browser work", "tell me what you can do"):
        yield "train", phrase, "other", "complete", {}, "jiwa"
    for phrase in ("mat bhejo", "nahi bhejna", "don't send", "never send", "send nahi karna",
                   "don't do it", "do not share", "do not forward", "abhi delete mat karna"):
        yield "train", phrase, "unknown", "negated", {}, "jiwa"
    for phrase in ("send to", "send the", "let me", "and then", "write a", "message to",
                   "ek mail aur", "but", "and", "aur", "lekin", "mera matlab hai ki"):
        yield "train", phrase, "unknown", "continuing", {}, "jiwa"
    for phrase in ("no actually", "actually use the other file", "sorry not this one",
                   "I meant someone else", "instead use my other account", "no I meant"):
        yield "train", phrase, "unknown", "correction", {}, "jiwa"
    for i,split in enumerate(("train","validation","test")):
        names = ("Riya Aman Meera Anil Sahil John Asha Ravi Neha Tara Raj Sam Isha Dev Mohit Sunita",
                 "Kumar Mona Arjun Paul", "Priya Sita Zoya Kabir Kunal Sara")[i].split()
        apps = ("Gmail Chrome Spotify Notepad Firefox Slack Zoom Word WhatsApp Outlook Teams Excel", "Brave Calculator Edge", "Safari Telegram PowerPoint Calendar")[i].split()
        prefixes = ("", "please ", "umm ", "jiwa ") if i==0 else ("",)
        for label, patterns in (PATTERNS | STATES).items():
            for pattern in patterns[i].split("|"):
                field = re.search(r"{(\w+)}",pattern)
                field = field[1] if field else None
                values = {"person":names, "file":[x+".pdf" for x in names], "app":apps,
                          "direction":["up","down","upar","neeche"], None:[""]}[field]
                for value in values:
                    slots = {field:value} if field else {}
                    for prefix in prefixes:
                        yield (split, prefix + pattern.format(**slots),
                               label if label in PATTERNS else "unknown",
                               label if label in STATES else "complete", slots, "jiwa")

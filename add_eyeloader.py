"""Adds the CHARM eye-loader intro to the landing page (charm-website-v2.html).
Run once from the CHARM folder:  python add_eyeloader.py
Safe to run twice. Makes charm-website-v2.html.bak_eye first."""
import os, shutil, sys
F = "charm-website-v2.html"
TAG = '<script src="/games/eyeloader.js"></script>'
if not os.path.exists(F):
    sys.exit("Run this from the CHARM folder (charm-website-v2.html not found).")
if not os.path.exists(os.path.join("games", "eyeloader.js")):
    sys.exit("games/eyeloader.js is missing - extract the zip into the CHARM folder first.")
s = open(F, encoding="utf-8").read()
if "eyeloader.js" in s:
    print("Already added - nothing to do."); sys.exit()
if "</head>" not in s:
    sys.exit("No </head> found in the landing page.")
shutil.copy(F, F + ".bak_eye")
open(F, "w", encoding="utf-8").write(s.replace("</head>", TAG + "\n</head>", 1))
print("Done. Backup saved as", F + ".bak_eye")

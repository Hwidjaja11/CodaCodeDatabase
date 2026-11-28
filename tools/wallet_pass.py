"""Build signed Apple Wallet passes (.pkpass) for CodaCode Studio ID cards.

Apple only accepts passes signed with a *Pass Type ID certificate*, which needs an Apple Developer Program
membership (paid). Nothing here can work without it. One-time setup:
  1. developer.apple.com > Certificates, IDs & Profiles > Identifiers > Pass Type IDs: create e.g. pass.com.codacode.idcard
  2. Create a certificate for that Pass Type ID, download it, and export the certificate + private key from
     Keychain Access as a .p12. Convert to PEM files:
         openssl pkcs12 -in pass.p12 -clcerts -nokeys -out pass-cert.pem
         openssl pkcs12 -in pass.p12 -nocerts -out pass-key.pem
  3. Download Apple's "Worldwide Developer Relations" intermediate certificate (G4) and convert it to
     wwdr.pem (openssl x509 -inform der -in AppleWWDRCAG4.cer -out wwdr.pem).
  4. Keep those files OUT of the repo. Pass them in with environment variables:
         CODA_PASS_TYPE_ID=pass.com.codacode.idcard   CODA_TEAM_ID=ABCDE12345
         CODA_PASS_CERT=/path/pass-cert.pem  CODA_PASS_KEY=/path/pass-key.pem
         CODA_PASS_KEY_PASSWORD=...  (only if the key has one)   CODA_WWDR_CERT=/path/wwdr.pem
Then run tools/build_cards.py as usual; it builds, encrypts and lists the passes.

The pass's barcode is the same 16-digit Code 128 number as the card, so scanning it signs in (see scan.js).
"""
import hashlib, io, json, os, subprocess, tempfile, zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
LOGO = ROOT / "docs" / "images" / "CodaCodeOfficialLogo.png"

DEPT_COLOUR = {"Music": (140, 192, 242), "Art": (199, 166, 238), "Ideas": (248, 217, 134), "Writing": (144, 221, 182),
               "Programming": (170, 185, 205), "QA": (245, 169, 201)}
ALL_COLOUR = (242, 164, 140)


def configured():
    need = ["CODA_PASS_TYPE_ID", "CODA_TEAM_ID", "CODA_PASS_CERT", "CODA_PASS_KEY", "CODA_WWDR_CERT"]
    return all(os.environ.get(k) for k in need)


def _rgb(c, mix=0.45):    # pastel: blend toward white
    return "rgb(%d, %d, %d)" % tuple(round(v + (255 - v) * mix) for v in c)


def _grouped(d):
    return " ".join(d[i:i + 4] for i in range(0, 16, 4))


def pass_json(person, digits):
    name = person["name"].replace(" (Alias)", "")
    level = int(digits[2])
    colour = ALL_COLOUR if person.get("all") else DEPT_COLOUR.get(person["departments"][0], (200, 200, 200))
    depts = (["All Departments"] if person.get("all") else []) + person["departments"]
    return {
        "formatVersion": 1,
        "passTypeIdentifier": os.environ["CODA_PASS_TYPE_ID"],
        "teamIdentifier": os.environ["CODA_TEAM_ID"],
        "serialNumber": digits,
        "organizationName": "CodaCode Game Dev Studios",
        "description": "CodaCode Studio ID",
        "logoText": "CodaCode",
        "backgroundColor": _rgb(colour),
        "foregroundColor": "rgb(34, 34, 34)",
        "labelColor": "rgb(90, 90, 90)",
        "barcodes": [{"format": "PKBarcodeFormatCode128", "message": digits, "messageEncoding": "iso-8859-1", "altText": _grouped(digits)}],
        "generic": {
            "primaryFields": [{"key": "name", "label": "STUDIO ID", "value": name}],
            "secondaryFields": [{"key": "level", "label": "EXECUTIVE LEVEL", "value": str(level) if level else "None"}],
            "auxiliaryFields": [{"key": "depts", "label": "DEPARTMENTS", "value": ", ".join(depts)}],
            "backFields": [
                {"key": "roles", "label": "Roles", "value": ", ".join(person["roles"])},
                {"key": "about", "label": "About", "value": "Scan this barcode on the CodaCode Database sign-in page, then enter the database password."},
            ],
        },
    }


def _images():
    from PIL import Image
    im = Image.open(LOGO).convert("RGBA")
    files = {}
    def put(name, img):
        b = io.BytesIO(); img.save(b, "PNG"); files[name] = b.getvalue()
    sq = Image.new("RGBA", (max(im.size),) * 2, (0, 0, 0, 0)); sq.paste(im, ((sq.width - im.width) // 2, (sq.height - im.height) // 2))
    for n, s in (("icon.png", 29), ("icon@2x.png", 58), ("icon@3x.png", 87)):
        put(n, sq.resize((s, s), Image.LANCZOS))
    for n, f in (("logo.png", 1), ("logo@2x.png", 2), ("logo@3x.png", 3)):
        h = 50 * f; w = round(im.width * h / im.height)
        if w > 160 * f: w = 160 * f; h = round(im.height * w / im.width)
        put(n, im.resize((w, h), Image.LANCZOS))
    return files


def build(person, digits):
    """Return (pkpass_bytes, sha256_of_pass_json). Needs configured() to be true."""
    pj = json.dumps(pass_json(person, digits), indent=2, sort_keys=True).encode()
    files = {"pass.json": pj, **_images()}
    manifest = json.dumps({n: hashlib.sha1(b).hexdigest() for n, b in sorted(files.items())}, indent=2).encode()
    with tempfile.TemporaryDirectory() as t:
        mp, sp = Path(t, "manifest.json"), Path(t, "signature")
        mp.write_bytes(manifest)
        cmd = ["openssl", "smime", "-binary", "-sign", "-signer", os.environ["CODA_PASS_CERT"], "-inkey", os.environ["CODA_PASS_KEY"],
               "-certfile", os.environ["CODA_WWDR_CERT"], "-in", str(mp), "-out", str(sp), "-outform", "DER"]
        if os.environ.get("CODA_PASS_KEY_PASSWORD"):
            cmd += ["-passin", "env:CODA_PASS_KEY_PASSWORD"]
        subprocess.run(cmd, check=True, capture_output=True)
        signature = sp.read_bytes()
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        for n, b in files.items():
            z.writestr(n, b)
        z.writestr("manifest.json", manifest)
        z.writestr("signature", signature)
    return buf.getvalue(), hashlib.sha256(pj).hexdigest()

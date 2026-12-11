"""Write a small, readable DOCX résumé for the journeys: python e2e/make_resume.py <path> <<< "text"."""

import sys
import zipfile
from xml.sax.saxutils import escape

text = sys.stdin.read()
body = "".join(f"<w:p><w:r><w:t>{escape(line)}</w:t></w:r></w:p>" for line in text.splitlines())
with zipfile.ZipFile(sys.argv[1], "w") as archive:
    archive.writestr("[Content_Types].xml", "<Types/>")
    archive.writestr(
        "word/document.xml",
        '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
        f"<w:body>{body}</w:body></w:document>",
    )

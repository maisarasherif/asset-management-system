"""Read text from the application's own regression download fixtures."""

import re
import sys
import xml.etree.ElementTree as ET
import zlib
from pathlib import Path
from zipfile import ZipFile


def pdf_text(path: Path) -> str:
    pdf = path.read_bytes()
    if not pdf.startswith(b"%PDF-"):
        raise ValueError("Expected a PDF download")

    # The matrix generator writes direct-length Flate streams for page content.
    # The regression fixtures use text supported by the PDF's standard font.
    text = []
    for stream in re.finditer(rb"<<([^<>]*)>>\s*stream\r?\n", pdf):
        attributes = stream[1]
        length = re.search(rb"/Length\s+(\d+)", attributes)
        if length and b"/FlateDecode" in attributes:
            body = zlib.decompress(pdf[stream.end():stream.end() + int(length[1])])
            if b"BT\n" in body and b"ET" in body:
                text.append(body.decode("latin-1"))
    if not text:
        raise ValueError("No matrix text streams found in PDF")
    return "\n".join(text)


def workbook_text(path: Path) -> str:
    with ZipFile(path) as workbook:
        strings = ET.fromstring(workbook.read("xl/sharedStrings.xml"))
        sheet = ET.fromstring(workbook.read("xl/worksheets/sheet1.xml"))
        return "\n".join([
            *(node.text or "" for node in strings.findall(".//{*}t")),
            *(node.text or "" for node in sheet.findall(".//{*}oddFooter")),
        ])


if __name__ == "__main__":
    download = Path(sys.argv[1])
    print(pdf_text(download) if download.suffix == ".pdf" else workbook_text(download))

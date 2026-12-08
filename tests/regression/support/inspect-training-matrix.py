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
            for text_object in re.finditer(rb"^BT\r?\n(.*?)^ET\r?$", body, re.MULTILINE | re.DOTALL):
                # jsPDF uses one text object per cell, with a separate Tj for each wrapped line.
                literals = re.findall(rb"\(((?:\\.|[^\\()])*)\)\s+Tj\b", text_object[1])
                if literals:
                    lines = [re.sub(rb"\\([\\()])", rb"\1", literal).decode("latin-1") for literal in literals]
                    text.append(" ".join(lines))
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

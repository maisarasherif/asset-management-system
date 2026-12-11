"""Read text from the application's own regression download fixtures."""

import json
import re
import sys
import xml.etree.ElementTree as ET
import zlib
from pathlib import Path
from zipfile import ZipFile


def pdf_pages(path: Path) -> list[dict]:
    pdf = path.read_bytes()
    if not pdf.startswith(b"%PDF-"):
        raise ValueError("Expected a PDF download")

    # The matrix generator writes direct-length Flate streams for page content.
    # The regression fixtures use text supported by the PDF's standard font.
    streams = {
        stream[1]: stream
        for stream in re.finditer(rb"^(\d+) 0 obj\r?\n<<([^<>]*)>>\s*stream\r?\n", pdf, re.MULTILINE)
    }
    pages = []
    for page in re.finditer(rb"^\d+ 0 obj\r?\n<<\s*/Type /Page\r?\n(.*?)^endobj", pdf, re.MULTILINE | re.DOTALL):
        contents = re.search(rb"/Contents (\d+) 0 R", page[1])
        media_box = re.search(rb"/MediaBox \[([^\]]+)\]", page[1])
        if not contents or not media_box:
            raise ValueError("Expected a matrix page with dimensions and a content stream")
        left, bottom, right, top = map(float, media_box[1].split())
        stream = streams[contents[1]]
        length = re.search(rb"/Length\s+(\d+)", stream[2])
        if not length or b"/FlateDecode" not in stream[2]:
            raise ValueError("Expected compressed matrix page content")
        body = zlib.decompress(pdf[stream.end():stream.end() + int(length[1])])
        text = []
        for text_object in re.finditer(rb"^BT\r?\n(.*?)^ET\r?$", body, re.MULTILINE | re.DOTALL):
            # jsPDF uses one text object per cell, with a separate Tj for each wrapped line.
            literals = re.findall(rb"\(((?:\\.|[^\\()])*)\)\s+Tj\b", text_object[1])
            if literals:
                lines = [re.sub(rb"\\([\\()])", rb"\1", literal).decode("latin-1") for literal in literals]
                text.append(" ".join(lines))
        # jsPDF emits RGB fill colors before the grid rectangles it paints.
        fills = sorted({
            tuple(round(float(channel) * 255) for channel in rgb)
            for rgb in re.findall(rb"^([\d.]+) ([\d.]+) ([\d.]+) rg\r?\n[^\r\n]+ re\r?$", body, re.MULTILINE)
        })
        pages.append({"width": right - left, "height": top - bottom, "text": "\n".join(text), "fill_colors": fills})
    if not pages:
        raise ValueError("No matrix text streams found in PDF")
    return pages


def workbook_text(path: Path) -> str:
    with ZipFile(path) as workbook:
        strings = ET.fromstring(workbook.read("xl/sharedStrings.xml"))
        sheet = ET.fromstring(workbook.read("xl/worksheets/sheet1.xml"))
        return "\n".join([
            *(node.text or "" for node in strings.findall(".//{*}t")),
            *(node.text or "" for node in sheet.findall(".//{*}oddFooter")),
        ])


def workbook_print_layout(path: Path) -> dict:
    with ZipFile(path) as workbook:
        sheet = ET.fromstring(workbook.read("xl/worksheets/sheet1.xml"))
        book = ET.fromstring(workbook.read("xl/workbook.xml"))
        page = sheet.find("./{*}pageSetup")
        fit = sheet.find("./{*}sheetPr/{*}pageSetUpPr")
        return {
            "paper": page.attrib if page is not None else {},
            "fit_to_page": fit.get("fitToPage") if fit is not None else None,
            "merges": [cell.get("ref") for cell in sheet.findall("./{*}mergeCells/{*}mergeCell")],
            "print_titles": book.findtext("./{*}definedNames/{*}definedName[@name='_xlnm.Print_Titles']"),
        }


if __name__ == "__main__":
    download = Path(sys.argv[1])
    if download.suffix == ".pdf":
        pages = pdf_pages(download)
        print(json.dumps(pages) if "--layout" in sys.argv else "\n".join(page["text"] for page in pages))
    else:
        print(json.dumps(workbook_print_layout(download)) if "--layout" in sys.argv else workbook_text(download))

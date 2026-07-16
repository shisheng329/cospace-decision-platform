from docx import Document
from docx.shared import Mm, Pt, RGBColor
from docx.enum.section import WD_ORIENT, WD_SECTION
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.table import WD_TABLE_ALIGNMENT, WD_CELL_VERTICAL_ALIGNMENT
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from pathlib import Path

TITLE = "Time Distances to Residential Food Amenities and Daily Walking Duration: A Cross-Sectional Study in Two Low Tier Chinese Cities"
OUT = Path("tmp_doc_build/output.docx")


def set_cell_shading(cell, fill="E7E6E6"):
    tcPr = cell._tc.get_or_add_tcPr()
    shd = tcPr.find(qn("w:shd"))
    if shd is None:
        shd = OxmlElement("w:shd")
        tcPr.append(shd)
    shd.set(qn("w:fill"), fill)


def set_cell_border(cell, **edges):
    tc = cell._tc
    tcPr = tc.get_or_add_tcPr()
    tcBorders = tcPr.first_child_found_in("w:tcBorders")
    if tcBorders is None:
        tcBorders = OxmlElement("w:tcBorders")
        tcPr.append(tcBorders)
    for edge in ("top", "left", "bottom", "right", "insideH", "insideV"):
        if edge in edges:
            edge_data = edges[edge]
            tag = "w:{}".format(edge)
            element = tcBorders.find(qn(tag))
            if element is None:
                element = OxmlElement(tag)
                tcBorders.append(element)
            for key in ["val", "sz", "space", "color"]:
                if key in edge_data:
                    element.set(qn("w:" + key), str(edge_data[key]))


def set_repeat_table_header(row):
    trPr = row._tr.get_or_add_trPr()
    tblHeader = OxmlElement("w:tblHeader")
    tblHeader.set(qn("w:val"), "true")
    trPr.append(tblHeader)


def set_row_cant_split(row):
    trPr = row._tr.get_or_add_trPr()
    cant = OxmlElement("w:cantSplit")
    trPr.append(cant)


def set_cell_text(cell, text, size=8.5, bold=False, align=WD_ALIGN_PARAGRAPH.CENTER):
    cell.text = ""
    p = cell.paragraphs[0]
    p.alignment = align
    p.paragraph_format.space_before = Pt(0)
    p.paragraph_format.space_after = Pt(0)
    p.paragraph_format.line_spacing = 1.0
    r = p.add_run(str(text))
    r.bold = bold
    r.font.name = "Arial"
    r._element.rPr.rFonts.set(qn("w:eastAsia"), "宋体")
    r.font.size = Pt(size)
    cell.vertical_alignment = WD_CELL_VERTICAL_ALIGNMENT.CENTER


def set_table_borders(table, size="6", color="808080"):
    for row in table.rows:
        for cell in row.cells:
            set_cell_border(
                cell,
                top={"val": "single", "sz": size, "color": color},
                bottom={"val": "single", "sz": size, "color": color},
                left={"val": "single", "sz": size, "color": color},
                right={"val": "single", "sz": size, "color": color},
            )


def add_caption(doc, text, before=True, size=10.5):
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.space_before = Pt(0 if before else 4)
    p.paragraph_format.space_after = Pt(5 if before else 0)
    r = p.add_run(text)
    r.bold = True
    r.font.name = "Arial"
    r._element.rPr.rFonts.set(qn("w:eastAsia"), "宋体")
    r.font.size = Pt(size)
    return p


def add_note(doc, text, size=8):
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(4)
    p.paragraph_format.space_after = Pt(0)
    p.paragraph_format.line_spacing = 1.0
    r = p.add_run(text)
    r.font.name = "Arial"
    r._element.rPr.rFonts.set(qn("w:eastAsia"), "宋体")
    r.font.size = Pt(size)
    return p


def set_section(section, landscape=False, margins=12):
    if landscape:
        section.orientation = WD_ORIENT.LANDSCAPE
        section.page_width = Mm(297)
        section.page_height = Mm(210)
    else:
        section.orientation = WD_ORIENT.PORTRAIT
        section.page_width = Mm(210)
        section.page_height = Mm(297)
    section.top_margin = Mm(margins)
    section.bottom_margin = Mm(margins)
    section.left_margin = Mm(margins)
    section.right_margin = Mm(margins)


def add_new_section(doc, landscape=False, margins=12):
    section = doc.add_section(WD_SECTION.NEW_PAGE)
    set_section(section, landscape, margins)
    return section


def style_table(table, header_rows=1, font_size=8.5):
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    table.autofit = True
    for ri, row in enumerate(table.rows):
        set_row_cant_split(row)
        if ri < header_rows:
            set_repeat_table_header(row)
        for cell in row.cells:
            for p in cell.paragraphs:
                p.paragraph_format.space_before = Pt(0)
                p.paragraph_format.space_after = Pt(0)
                p.paragraph_format.line_spacing = 1.0
                for r in p.runs:
                    r.font.name = "Arial"
                    r._element.rPr.rFonts.set(qn("w:eastAsia"), "宋体")
                    r.font.size = Pt(font_size)
            if ri < header_rows:
                set_cell_shading(cell)
                for p in cell.paragraphs:
                    for r in p.runs:
                        r.bold = True
    set_table_borders(table)


def merge_vertical(table, col, start, end, text, size=8.5):
    merged = table.cell(start, col).merge(table.cell(end, col))
    set_cell_text(merged, text, size=size, bold=True)
    return merged


def add_table1(doc):
    add_caption(doc, "表1. 中国现行土地利用分类（GB/T 21010—2017，原国土资源部2017年发布）")
    rows = [
        ("1", "耕地"), ("2", "园地"), ("3", "林地"), ("4", "草地"),
        ("5", "商服用地"), ("6", "工矿仓储用地"), ("7", "住宅用地"),
        ("8", "公共管理与公共服务用地"), ("9", "特殊用地"),
        ("10", "交通运输用地"), ("11", "水域及水利设施用地"), ("12", "其他土地"),
    ]
    table = doc.add_table(rows=1, cols=2)
    set_cell_text(table.cell(0,0), "序号", 10, True)
    set_cell_text(table.cell(0,1), "现行土地利用分类", 10, True)
    for no, label in rows:
        cells = table.add_row().cells
        set_cell_text(cells[0], no, 10)
        set_cell_text(cells[1], label, 10, align=WD_ALIGN_PARAGRAPH.LEFT)
    style_table(table, 1, 10)


def no_border(cell):
    set_cell_border(
        cell,
        top={"val":"nil"}, bottom={"val":"nil"}, left={"val":"nil"}, right={"val":"nil"}
    )


def box_cell(cell, text, fill="FFFFFF", size=10):
    set_cell_text(cell, text, size=size, bold=True)
    set_cell_shading(cell, fill)
    set_cell_border(
        cell,
        top={"val":"single","sz":"10","color":"808080"},
        bottom={"val":"single","sz":"10","color":"808080"},
        left={"val":"single","sz":"10","color":"808080"},
        right={"val":"single","sz":"10","color":"808080"},
    )


def add_figure1(doc):
    table = doc.add_table(rows=7, cols=3)
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    table.autofit = True
    for row in table.rows:
        for c in row.cells:
            no_border(c)
            c.vertical_alignment = WD_CELL_VERTICAL_ALIGNMENT.CENTER
    box_cell(table.cell(0,0), "运城调查\n(n = 200)", "F2F2F2", 10)
    box_cell(table.cell(0,2), "绥化调查\n(n = 200)", "F2F2F2", 10)
    set_cell_text(table.cell(1,0), "↓", 16, True)
    set_cell_text(table.cell(1,2), "↓", 16, True)
    box_cell(table.cell(2,0), "剔除低质量数据\n(n = 17)", "FFFFFF", 9)
    set_cell_text(table.cell(2,1), "↘      ↙", 15, True)
    box_cell(table.cell(2,2), "剔除低质量数据\n(n = 5)", "FFFFFF", 9)
    merged = table.cell(3,0).merge(table.cell(3,2))
    box_cell(merged, "原始数据集\n(n = 378)", "F2F2F2", 10)
    set_cell_text(table.cell(4,0), "↓", 16, True)
    excl = table.cell(4,1).merge(table.cell(4,2))
    box_cell(excl, "排除数据：\n步行时长缺失（n = 2）\n年龄组缺失（n = 1）\n受教育程度缺失（n = 2）\n家庭收入缺失（n = 1）\n年龄低于18岁或高于60岁（n = 18）", "FFFFFF", 8.5)
    merged2 = table.cell(5,0).merge(table.cell(5,2))
    box_cell(merged2, "最终分析数据集\n(n = 354)", "D9EAD3", 10)
    for c in table.rows[6].cells:
        no_border(c)
    add_caption(doc, "图1. 数据采集与样本筛选流程。", before=False)


def add_table2(doc):
    add_caption(doc, "表2. 社会人口学特征的描述性分析。")
    data = [
        ("城市", "运城", "171", "48.31"), ("城市", "绥化", "183", "51.69"),
        ("性别", "男性", "183", "51.69"), ("性别", "女性", "171", "48.31"),
        ("年龄组", "18–35岁", "187", "52.82"), ("年龄组", "36–59岁", "167", "47.18"),
        ("受教育程度", "大专及以下", "277", "78.25"), ("受教育程度", "本科及以上", "77", "21.75"),
        ("职业", "受雇就业", "149", "42.09"), ("职业", "个体经营", "75", "21.19"), ("职业", "其他", "130", "36.72"),
        ("家庭收入（元）", "3000及以下", "80", "22.60"), ("家庭收入（元）", "3001–5000", "131", "37.01"), ("家庭收入（元）", "5001及以上", "143", "40.40"),
    ]
    table = doc.add_table(rows=1, cols=4)
    for i, h in enumerate(["社会人口学特征", "类别", "N", "%"]):
        set_cell_text(table.cell(0,i), h, 9.5, True)
    for row in data:
        cells = table.add_row().cells
        for i, v in enumerate(row):
            set_cell_text(cells[i], v, 9.2, align=WD_ALIGN_PARAGRAPH.LEFT if i < 2 else WD_ALIGN_PARAGRAPH.CENTER)
    # merge category labels
    starts = [(1,2,"城市"),(3,4,"性别"),(5,6,"年龄组"),(7,8,"受教育程度"),(9,11,"职业"),(12,14,"家庭收入（元）")]
    for s,e,t in starts:
        merge_vertical(table,0,s,e,t,9.2)
    style_table(table,1,9.2)


T3 = {
"（果蔬）市场": [
("1–5分钟","91/26%","97/27%","4.69（2.37–9.28）","0.000 ***","3.42（1.65–7.08）","0.001 ***"),
("6–10分钟","37/10%","52/15%","3.56（1.68–7.53）","0.001 ***","3.33（1.50–7.36）","0.003 **"),
(">10分钟","12/3%","60/17%","1","","1",""), ("未知","1/0%","4/1%","","","","")],
"果蔬流动摊贩": [
("1–5分钟","91/26%","101/29%","3.28（1.70–6.32）","0.000 ***","2.90（1.43–5.87）","0.003 **"),
("6–10分钟","36/10%","60/17%","2.19（1.06–4.50）","0.034 *","2.37（1.09–5.14）","0.029 *"),
(">10分钟","14/4%","51/14%","1","","1",""), ("未知","0/0%","1/0%","","","","")],
"小吃/早餐流动摊贩": [
("1–5分钟","104/29%","95/27%","7.12（3.21–15.75）","0.000 ***","5.25（2.25–12.22）","0.000 ***"),
("6–10分钟","27/8%","62/18%","2.83（1.18–6.76）","0.019 *","3.41（1.36–8.55）","0.009 **"),
(">10分钟","8/2%","52/15%","1","","1",""), ("未知","2/1%","4/1%","","","","")],
"便利店/小型杂货店": [
("1–5分钟","113/32%","121/34%","6.07（2.48–14.88）","0.000 ***","4.67（1.80–12.08）","0.001 ***"),
("6–10分钟","22/6%","53/15%","2.70（1.00–7.28）","0.050 *","2.12（0.74–6.07）","0.159"),
(">10分钟","6/2%","39/11%","1","","1",""), ("未知","0/0%","0/0%","","","","")],
"超市": [
("1–5分钟","90/25%","87/25%","4.09（2.31–7.24）","0.000 ***","2.30（1.17–4.51）","0.016 *"),
("6–10分钟","31/9%","46/13%","2.66（1.36–5.20）","0.004 **","2.04（0.99–4.22）","0.054"),
(">10分钟","20/6%","79/22%","1","","1",""), ("未知","0/0%","1/0%","","","","")],
"餐馆": [
("1–5分钟","77/22%","71/20%","4.96（2.80–8.78）","0.000 ***","3.52（1.87–6.64）","0.000 ***"),
("6–10分钟","40/11%","41/12%","4.46（2.35–8.48）","0.000 ***","3.87（1.95–7.66）","0.000 ***"),
(">10分钟","21/6%","96/27%","1","","1",""), ("未知","3/1%","5/1%","","","","")],
"咖啡馆/茶馆": [
("1–5分钟","18/5%","19/5%","2.03（0.99–4.14）","0.053","1.45（0.65–3.21）","0.363"),
("6–10分钟","24/7%","25/7%","2.05（1.08–3.90）","0.028 *","1.44（0.70–2.96）","0.318"),
(">10分钟","58/16%","124/35%","1","","1",""), ("未知","41/12%","45/13%","","","","")],
}


def add_table3(doc):
    add_caption(doc, "表3. 居住区食物环境变量与自评每日步行时长关联的Logistic回归分析。", size=10)
    headers = ["食物设施类型","步行距离",">60分钟\nN/%","≤60分钟\nN/%","单因素 OR（95% CI）","p值","多因素 OR（95% CI）","p值"]
    table = doc.add_table(rows=1, cols=len(headers))
    for i,h in enumerate(headers): set_cell_text(table.cell(0,i),h,7.5,True)
    row_index = 1
    for cat, rows in T3.items():
        start = row_index
        for vals in rows:
            cells = table.add_row().cells
            set_cell_text(cells[0], "", 7.2)
            for j,v in enumerate(vals,1): set_cell_text(cells[j],v,7.2)
            row_index += 1
        merge_vertical(table,0,start,row_index-1,cat,7.2)
    style_table(table,1,7.2)
    add_note(doc, "注：OR为优势比，CI为置信区间。a 以每日步行时长≤60分钟为参照组。b 多因素分析调整了城市（运城、绥化）、性别、年龄组、受教育程度、家庭收入和职业。* p≤0.05，** p≤0.01，*** p≤0.001。", 7.3)


T4 = {
"（果蔬）市场":[
("1–5分钟","38/20%","55/29%","3.22（1.08–9.59）","0.036 *","53/32%","42/25%","3.78（1.39–10.33）","0.009 **"),
("6–10分钟","18/10%","32/17%","3.44（1.05–11.32）","0.042 *","19/11%","20/12%","3.12（1.04–9.30）","0.041 *"),
(">10分钟","5/3%","35/19%","1","","7/4%","25/15%","1",""), ("未知","1/1%","3/2%","","","0/0%","1/1%","","")],
"果蔬流动摊贩":[
("1–5分钟","40/21%","62/33%","2.71（0.90–8.21）","0.078","51/31%","39/23%","3.22（1.25–8.27）","0.015 *"),
("6–10分钟","17/9%","33/18%","2.79（0.83–9.35）","0.097","19/11%","27/16%","1.90（0.66–5.47）","0.232"),
(">10分钟","5/3%","29/16%","1","","9/5%","22/13%","1",""), ("未知","0/0%","1/1%","","","0/0%","0/0%","","")],
"小吃/早餐流动摊贩":[
("1–5分钟","46/25%","52/28%","7.13（1.51–33.56）","0.013 *","58/35%","43/26%","5.24（1.77–15.51）","0.003 **"),
("6–10分钟","14/7%","44/24%","4.63（0.92–23.31）","0.063","13/8%","18/11%","2.88（0.86–9.57）","0.085"),
(">10分钟","2/1%","26/14%","1","","6/4%","26/16%","1",""), ("未知","0/0%","3/2%","","","2/1%","1/1%","","")],
"便利店/小型杂货店":[
("1–5分钟","49/26%","66/35%","6.45（1.34–30.93）","0.020 *","64/38%","55/33%","3.71（1.08–12.81）","0.038 *"),
("6–10分钟","11/6%","36/19%","2.35（0.43–12.80）","0.322","11/7%","17/10%","1.90（0.47–7.73）","0.368"),
(">10分钟","2/1%","23/12%","1","","4/2%","16/10%","1",""), ("未知","0/0%","0/0%","","","0/0%","0/0%","","")],
"超市":[
("1–5分钟","37/20%","45/24%","1.98（0.75–5.22）","0.169","53/32%","42/25%","2.90（1.09–7.74）","0.034 *"),
("6–10分钟","16/9%","33/18%","1.48（0.53–4.10）","0.455","15/9%","13/8%","3.11（1.06–9.08）","0.038 *"),
(">10分钟","9/5%","46/25%","1","","11/7%","33/20%","1",""), ("未知","0/0%","1/1%","","","0/0%","0/0%","","")],
"餐馆":[
("1–5分钟","35/19%","37/20%","4.79（1.88–12.16）","0.001 ***","42/25%","34/20%","3.08（1.19–7.96）","0.020 *"),
("6–10分钟","18/10%","27/14%","4.37（1.57–12.13）","0.005 **","22/13%","14/8%","3.88（1.45–10.37）","0.007 **"),
(">10分钟","8/4%","58/31%","1","","13/8%","38/23%","1",""), ("未知","1/1%","3/2%","","","2/1%","2/1%","","")],
"咖啡馆/茶馆":[
("1–5分钟","10/5%","11/6%","1.93（0.62–5.97）","0.253","8/5%","8/5%","0.88（0.27–2.92）","0.834"),
("6–10分钟","15/8%","13/7%","2.31（0.83–6.41）","0.107","9/5%","12/7%","0.91（0.32–2.64）","0.867"),
(">10分钟","26/14%","75/40%","1","","32/19%","49/29%","1",""), ("未知","11/6%","26/14%","","","30/18%","19/11%","","")],
}


def add_table4(doc):
    add_caption(doc, "表4. 按年龄组分层的居住区食物环境变量与自评每日步行时长关联的Logistic回归分析。", size=9.5)
    headers = ["食物设施类型","步行距离","18–35岁 >60\nN/%","18–35岁 ≤60\nN/%","18–35岁 OR（95% CI）","p值","36–59岁 >60\nN/%","36–59岁 ≤60\nN/%","36–59岁 OR（95% CI）","p值"]
    table = doc.add_table(rows=1, cols=len(headers))
    for i,h in enumerate(headers): set_cell_text(table.cell(0,i),h,6.8,True)
    row_index=1
    for cat, rows in T4.items():
        start=row_index
        for vals in rows:
            cells=table.add_row().cells
            set_cell_text(cells[0],"",6.5)
            for j,v in enumerate(vals,1): set_cell_text(cells[j],v,6.5)
            row_index+=1
        merge_vertical(table,0,start,row_index-1,cat,6.5)
    style_table(table,1,6.5)
    add_note(doc, "注：OR为优势比，CI为置信区间。a 以每日步行时长≤60分钟为参照组。b 多因素分析调整了城市、性别、年龄组、受教育程度、家庭收入和职业。* p≤0.05，** p≤0.01，*** p≤0.001。", 7)


def add_table5(doc):
    add_caption(doc, "表5. 居住区食物环境多样性与自评每日步行时长关联的Logistic回归分析。", size=10)
    headers=["多样性水平",">60分钟 N","≤60分钟 N","未调整 OR（95% CI）","p值","调整后 OR（95% CI）","p值"]
    table=doc.add_table(rows=1,cols=len(headers))
    for i,h in enumerate(headers): set_cell_text(table.cell(0,i),h,8.5,True)
    rows=[
        ("第三分位组（4.57–5.00）","24","95","3.79（2.16–6.63）","0.000","3.12（1.61–6.04）","0.001"),
        ("第二分位组（3.71–4.43）","66","69","4.12（2.27–7.47）","0.000","2.91（1.59–5.33）","0.001"),
        ("第一分位组（1.71–3.57）","51","49","1","","1","")]
    for row in rows:
        cells=table.add_row().cells
        for i,v in enumerate(row): set_cell_text(cells[i],v,8.5,align=WD_ALIGN_PARAGRAPH.LEFT if i==0 else WD_ALIGN_PARAGRAPH.CENTER)
    style_table(table,1,8.5)
    add_note(doc, "注：OR为优势比，CI为置信区间。a 调整变量包括城市、性别、年龄组、受教育程度、家庭收入和职业。b 居住区食物设施多样性为前往7类食物设施的步行时间平均得分：1–5分钟=5，6–10分钟=4，11–20分钟=3，21–30分钟=2，31分钟以上或不知道=1；由于对某设施“不知道”通常意味着其步行距离较远，故编码为1。", 7.5)


def main():
    doc=Document()
    set_section(doc.sections[0], False, 14)
    normal=doc.styles["Normal"]
    normal.font.name="Arial"
    normal._element.rPr.rFonts.set(qn("w:eastAsia"),"宋体")
    normal.font.size=Pt(9)

    add_table1(doc)
    add_new_section(doc, False, 14)
    add_figure1(doc)
    add_new_section(doc, False, 14)
    add_table2(doc)
    add_new_section(doc, True, 10)
    add_table3(doc)
    add_new_section(doc, True, 8)
    add_table4(doc)
    add_new_section(doc, True, 12)
    add_table5(doc)

    core=doc.core_properties
    core.title=TITLE
    core.subject="论文中文图表翻译与订正版"
    core.author="OpenAI"
    doc.save(OUT)

if __name__=="__main__":
    main()

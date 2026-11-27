import json,datetime as D
from openpyxl import Workbook
from openpyxl.styles import Font
from openpyxl.worksheet.table import Table,TableStyleInfo
from openpyxl.formatting.rule import ColorScaleRule
R=[r for r in json.load(open("res.json",encoding="utf-8")) if r["directo_precio"]]
DIAS=["lun","mar","mié","jue","vie","sáb","dom"]
wb=Workbook()
def hoja(ws,rows,name):
    ws.append(["Ida","Día ida","Vuelta","Día vuelta","Noches","Precio i/v directo (€)","Aerolínea","Ocasión"])
    for i,r in enumerate(rows,2):
        a=D.date.fromisoformat(r["ida"]);b=D.date.fromisoformat(r["vuelta"])
        ws.append([a,DIAS[a.weekday()],b,DIAS[b.weekday()],(b-a).days,r["directo_precio"],r["directo_aero"],r["tipo"]])
        ws.cell(i,1).number_format=ws.cell(i,3).number_format="dd/mm/yyyy"
        ws.cell(i,6).number_format='#,##0 "€"'
    n=len(rows)+1
    t=Table(displayName=name,ref=f"A1:H{n}");t.tableStyleInfo=TableStyleInfo(name="TableStyleMedium2",showRowStripes=True);ws.add_table(t)
    ws.conditional_formatting.add(f"F2:F{n}",ColorScaleRule(start_type="min",start_color="63BE7B",mid_type="percentile",mid_value=50,mid_color="FFEB84",end_type="max",end_color="F8696B"))
    for col,w in zip("ABCDEFGH",[11,8,11,10,8,20,24,26]): ws.column_dimensions[col].width=w
    ws.freeze_panes="A2"
ws=wb.active;ws.title="Más baratos";hoja(ws,sorted(R,key=lambda r:r["directo_precio"]),"Baratos")
hoja(wb.create_sheet("Por fecha"),sorted(R,key=lambda r:r["ida"]),"PorFecha")
n=wb.create_sheet("Notas")
for l in ["Google Flights, consultado 21/11/2026. Solo vuelos directos BRU-LPA, 1 adulto, turista, sin equipaje facturado.","Precio ida y vuelta por persona en EUR; puede variar al reservar."]: n.append([l])
n.column_dimensions["A"].width=100
wb.save("vuelos_BRU_LPA_directos.xlsx")
print(len(R))
for r in sorted(R,key=lambda r:r["directo_precio"])[:10]: print(r["tipo"],r["ida"],r["vuelta"],r["directo_precio"],r["directo_aero"])

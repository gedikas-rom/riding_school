import frappe
from riding_school.riding_school.api import planning as p
from riding_school.riding_school.api.slot_generator import get_calendar_events

def run():
    out = []
    try:
        out.append(("page exists", frappe.db.exists("Page", "slot-generator")))
        ev = get_calendar_events("2026-11-30", "2026-12-06", {})
        out.append(("calendar events", len(ev), ev[0]["title"] if ev else None))
        ins = frappe.get_all("RS Instructor", pluck="name", limit=1)[0]
        horses = frappe.get_all("RS Horse", filters={"status": "Active"}, pluck="name", limit=2)
        rider = frappe.get_all("RS Rider", pluck="name", limit=1)[0]
        s = p.create_slot("2026-12-21", "09:00:00", ins)
        p.add_participant(s["name"], rider=rider, horse=horses[0])
        r = p.add_participant(s["name"], horse=horses[1])
        out.append(("replace", [(x["rider"], x["horse"]) for x in r["participants"]], horses))
    except Exception:
        import traceback; out.append(("EXC", traceback.format_exc()[-1200:]))
    finally:
        frappe.db.rollback()
    for o in out: print(o)

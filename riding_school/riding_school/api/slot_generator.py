"""Zeitslots: Kalenderansicht und Statuswechsel. Geplant wird auf der Plantafel (api/planning.py)."""

import frappe
from frappe import _


@frappe.whitelist()
def get_calendar_events(start, end, field_map, filters=None, doctype="RS Lesson Slot"):
    from frappe.utils import getdate

    events = frappe.get_all(
        "RS Lesson Slot",
        filters={
            "slot_date": ["between", [getdate(start), getdate(end)]],
            "status": ["!=", "Cancelled"]
        },
        fields=["name", "slot_date", "start_time", "end_time", "instructor", "status", "slot_type"]
    )
    instructor_names = dict(frappe.get_all("RS Instructor", fields=["name", "full_name"], as_list=True))

    STATUS_COLORS = {
        "Open": "#f5a623",
        "Planned": "#aed6f1",
        "Released": "#2e86c1",
        "Booked": "#a9dfbf",
        "Completed": "#27ae60",
        "Cancelled": "#e74c3c"
    }

    result = []
    for e in events:
        instructor_name = instructor_names.get(e.instructor, e.instructor) if e.instructor else "Kein Lehrer"

        start_dt = f"{e.slot_date}T{str(e.start_time)}"
        end_dt = f"{e.slot_date}T{str(e.end_time)}"

        title = f"{instructor_name} [{e.status}]"

        result.append({
            "name": e.name,
            "title": title,
            "start": start_dt,
            "end": end_dt,
            "color": STATUS_COLORS.get(e.status, "#5e9bfc"),
            "allDay": 0
        })

    return result


@frappe.whitelist()
def set_slot_status(slot_name, status):
    """Setzt den Status eines Slots"""
    allowed_transitions = {
        'Open': ['Planned', 'Cancelled'],
        'Planned': ['Open', 'Released', 'Cancelled'],
        'Released': ['Planned', 'Open', 'Booked', 'Completed', 'Cancelled'],
        'Booked': ['Completed', 'Cancelled'],
    }

    slot = frappe.get_doc("RS Lesson Slot", slot_name)
    allowed = allowed_transitions.get(slot.status, [])

    if status not in allowed:
        frappe.throw(
            _("Statusübergang von '{0}' nach '{1}' ist nicht erlaubt.").format(slot.status, status)
        )

    slot.status = status
    slot.save(ignore_permissions=True)

    # Bei Abschluss: Zeitkarte abbuchen
    if status == "Completed":
        booking = frappe.db.get_value(
            "RS Booking",
            {"lesson_slot": slot_name, "status": ["in", ["Reserved", "Confirmed"]], "billing_type": "Time Card"},
            ["name", "time_card"],
            as_dict=True
        )
        if booking and booking.time_card:
            tc = frappe.get_doc("RS Time Card", booking.time_card)
            tc.used_lessons = (tc.used_lessons or 0) + 1
            tc.remaining_lessons = (tc.total_lessons or 0) - tc.used_lessons
            if tc.remaining_lessons <= 0:
                tc.status = "Exhausted"
            tc.save(ignore_permissions=True)
            frappe.logger().info(f"Zeitkarte {tc.name} abgebucht: {tc.remaining_lessons} verbleibend")

        # Buchung auf Completed setzen
        frappe.db.set_value("RS Booking", 
            {"lesson_slot": slot_name, "status": ["!=", "Cancelled"]},
            "status", "Completed"
        )

    frappe.db.commit()
    return {"success": True, "status": status}

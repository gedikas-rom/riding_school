"""Den Status „Open“ von Zeitslots abschaffen: Neue Stunden entstehen auf der Plantafel als
„Planned“; alte offene Stunden (aus dem früheren Slot-Generator) werden ebenfalls „Planned“."""

import frappe


def execute():
	frappe.db.set_value("RS Lesson Slot", {"status": "Open"}, "status", "Planned", update_modified=False)

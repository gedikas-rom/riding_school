"""Die Seite „Slot Generator“ wurde durch die Plantafel ersetzt; den alten Page-Datensatz entfernen."""

import frappe


def execute():
	frappe.delete_doc("Page", "slot-generator", ignore_missing=True, force=True)

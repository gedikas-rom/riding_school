import frappe

def run():
    assert frappe.db.get_value("RS Booking", "BU-2026-00020", "lesson_slot") == "ZS-20261221-0900-01"
    frappe.delete_doc("RS Booking", "BU-2026-00020", ignore_permissions=True, force=True)
    frappe.delete_doc("RS Lesson Slot", "ZS-20261221-0900-01", ignore_permissions=True, force=True)
    for dt, name in (("RS Booking", "BU-2026-00020"), ("RS Lesson Slot", "ZS-20261221-0900-01")):
        frappe.db.delete("Deleted Document", {"deleted_doctype": dt, "deleted_name": name})
        frappe.db.delete("Version", {"ref_doctype": dt, "docname": name})
    frappe.db.sql("update tabSeries set current = 19 where name = 'BU-2026-'")
    frappe.db.sql("delete from tabSeries where name = 'ZS-20261221-0900-'")
    frappe.db.commit()
    print("ok", frappe.db.exists("RS Booking", "BU-2026-00020"), frappe.db.exists("RS Lesson Slot", "ZS-20261221-0900-01"),
          frappe.db.sql("select current from tabSeries where name='BU-2026-'"))

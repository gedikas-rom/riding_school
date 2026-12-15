import frappe
def run():
    frappe.set_user("Administrator")
    from frappe.desk.desk_page import getpage
    getpage("plantafel")
    d = frappe.response.docs[0]
    print({"script": len(d.get("script") or ""), "style": len(d.get("style") or ""), "title": d.title})

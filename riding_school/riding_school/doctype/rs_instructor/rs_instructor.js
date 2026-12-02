frappe.ui.form.on("RS Instructor", {
    refresh(frm) {
        // Logbuch des Reitlehrers öffnen, nur für Rollen mit Zugriff auf die Seite
        if (frm.is_new() || !frappe.boot.allowed_pages?.includes("instructor-log")) return;

        frm.add_custom_button(__("Logbuch"), () => {
            frappe.route_options = { instructor: frm.doc.name };
            frappe.set_route("instructor-log");
        });
    },
});

app_name = "riding_school"
app_title = "Riding School"
app_publisher = "Svan GmbH"
app_description = "Riding school management for ERPNext"
app_email = "ronny.olm@svan.gmbh"
app_license = "mit"

add_to_apps_screen = [
    {
        "name": "riding-school",
        "logo": "/assets/riding_school/images/horse.svg",
        "title": "Riding School",
        "route": "/desk/riding-school"
    }
]

# DocTypes liegen als JSON unter riding_school/riding_school/doctype (frappe 16 erlaubt sie nicht als Fixture).
# Hier nur Customizing wie Custom Field, Property Setter, Workflow eintragen.
fixtures = []

app_include_js = []
app_include_css = []
# Eigene Icons (z. B. chess-knight), die Frappes Lucide-Satz noch nicht enthält
app_include_icons = ["/assets/riding_school/icons/icons.svg"]

modules_to_load = ["Riding School"]

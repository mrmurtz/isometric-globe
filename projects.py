#  type this into terminal to start the server: python3 -m uvicorn main:app --reload --port 8000
import os
import math
import json
import requests
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from dotenv import load_dotenv

# Load environment variables from .env file
load_dotenv()

app = FastAPI()

# Allow your front-end origin (for local dev, allow localhost)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],  # tighten this later in prod
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

ISOMETRIC_PROJECTS_URL = "https://api.isometric.com/registry/v0/projects"
CLIENT_SECRET = os.getenv("ISOMETRIC_CLIENT_SECRET")

if not CLIENT_SECRET:
    raise ValueError("ISOMETRIC_CLIENT_SECRET environment variable is required. Please set it in your .env file.")


def get_all_projects():
    """
    Fetches all Isometric projects from the API and returns them in the format:
    [{ lat: , lon: , project_name: , supplier_name: , pathway:, color: 0xA3CA9C }]
    
    Returns:
        list: A list of dictionaries containing project information
    """
    projects_list = []
    after = None
    headers = {"x-client-secret": CLIENT_SECRET}
    default_color = 0xA3CA9C  # Default color for all projects (green)
    mineralisation_color = 0xd376dd #pink
    nbs_color = 0x6ec45f #green
    bicrs_color = 0xf7c954 #gold
    dac_color = 0xd2675c #red
    marine_color = 0x6c9ada #blue
    
    # Map pathways to their corresponding colors
    pathway_color_map = {
        "biomass_carbon_removal_and_storage": bicrs_color,
        "enhanced_weathering": mineralisation_color,
        "direct_air_capture": dac_color,
        "marine": marine_color,
        "reforestation": nbs_color
    }

    while True:
        params = {
            "first": 50,  # max allowed per page
        }
        if after:
            params["after"] = after

        resp = requests.get(ISOMETRIC_PROJECTS_URL, headers=headers, params=params)
        resp.raise_for_status()
        data = resp.json()

        # Process each project node
        for node in data["nodes"]:
            # Extract location information - handle None values
            # Using 'or {}' ensures we always have a dict, even if location is None
            location = node.get("location") or {}
            lat = location.get("latitude") if isinstance(location, dict) else None
            lon = location.get("longitude") if isinstance(location, dict) else None
            
            # Extract project name
            project_name = node.get("name", "")
            
            # Extract supplier name from supplier.organisation.name - handle None values
            supplier = node.get("supplier") or {}
            organisation = (supplier.get("organisation") or {}) if isinstance(supplier, dict) else {}
            supplier_name = organisation.get("name", "") if isinstance(organisation, dict) else ""
            
            # Extract pathway
            pathway = node.get("pathway", "")
            
            # Determine color based on pathway, fallback to default if pathway not found
            project_color = pathway_color_map.get(pathway, default_color)
            
            # Only add projects that have valid latitude and longitude
            if lat is not None and lon is not None:
                projects_list.append({
                    "lat": lat,
                    "lon": lon,
                    "project_name": project_name,
                    "supplier_name": supplier_name,
                    "pathway": pathway,
                    "color": project_color
                })

        page_info = data["page_info"]
        if not page_info["has_next_page"]:
            break

        after = page_info["end_cursor"]
    
    return projects_list



def format_as_js_objects(data):
    """
    Formats a list of dictionaries as JavaScript object notation (unquoted keys).
    Example: {lat: 51.5, lon: -0.12} instead of {'lat': 51.5, 'lon': -0.12}
    """
    def format_value(v):
        if isinstance(v, str):
            return f'"{v}"'
        elif isinstance(v, (int, float)):
            return str(v)
        elif isinstance(v, bool):
            return "true" if v else "false"
        elif v is None:
            return "null"
        else:
            return json.dumps(v)
    
    def format_dict(d):
        pairs = []
        for key, value in d.items():
            # Format color as hex (0x...)
            if key == "color" and isinstance(value, int):
                formatted_value = f"0x{value:06X}"
            else:
                formatted_value = format_value(value)
            pairs.append(f"{key}: {formatted_value}")
        return "{" + ", ".join(pairs) + "}"
    
    if isinstance(data, list):
        items = [format_dict(item) for item in data]
        return "[" + ", ".join(items) + "]"
    elif isinstance(data, dict):
        return format_dict(data)
    else:
        return str(data)


if __name__ == "__main__":
    projects = get_all_projects()
    print(format_as_js_objects(projects))
import os
import time
import urllib.request
import xml.etree.ElementTree as ET
from flask import Flask, jsonify, render_template, request

app = Flask(__name__)

FEED_URL = "https://docs.cloud.google.com/feeds/bigquery-release-notes.xml"
USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"

# In-memory cache for feed data
feed_cache = {
    "data": None,
    "last_fetched": 0,
    "expiry_seconds": 600  # 10 minutes cache
}

def fetch_and_parse_feed(force_refresh=False):
    now = time.time()
    
    # Return cache if valid and not force refreshing
    if not force_refresh and feed_cache["data"] and (now - feed_cache["last_fetched"] < feed_cache["expiry_seconds"]):
        return feed_cache["data"], "cache"
    
    try:
        req = urllib.request.Request(
            FEED_URL, 
            headers={'User-Agent': USER_AGENT}
        )
        
        # Add timeout to avoid hanging
        with urllib.request.urlopen(req, timeout=10) as response:
            xml_data = response.read()
        
        # Parse XML
        root = ET.fromstring(xml_data)
        ns = {'atom': 'http://www.w3.org/2005/Atom'}
        
        feed_title = root.find('atom:title', ns)
        feed_title_text = feed_title.text if feed_title is not None else "BigQuery Release Notes"
        
        feed_updated = root.find('atom:updated', ns)
        feed_updated_text = feed_updated.text if feed_updated is not None else ""
        
        entries = []
        for entry in root.findall('atom:entry', ns):
            title = entry.find('atom:title', ns)
            title_text = title.text if title is not None else "Unknown Date"
            
            updated = entry.find('atom:updated', ns)
            updated_text = updated.text if updated is not None else ""
            
            # Find the alternate link
            link_elem = entry.find("atom:link[@rel='alternate']", ns)
            if link_elem is None:
                link_elem = entry.find("atom:link", ns)
            link_url = link_elem.attrib.get('href', '') if link_elem is not None else ''
            
            content_elem = entry.find('atom:content', ns)
            content_text = content_elem.text if content_elem is not None else ''
            
            entries.append({
                'title': title_text,
                'updated': updated_text,
                'link': link_url,
                'content': content_text
            })
            
        result = {
            'title': feed_title_text,
            'updated': feed_updated_text,
            'entries': entries
        }
        
        # Update cache
        feed_cache["data"] = result
        feed_cache["last_fetched"] = now
        return result, "network"
        
    except Exception as e:
        # If network call fails but we have a cache (even if expired), fall back to it
        if feed_cache["data"]:
            return feed_cache["data"], "fallback_cache"
        raise e

@app.route('/')
def index():
    return render_template('index.html')

@app.route('/api/release-notes')
def get_release_notes():
    force = request.args.get('force', 'false').lower() == 'true'
    try:
        data, source = fetch_and_parse_feed(force_refresh=force)
        return jsonify({
            'success': True,
            'source': source,
            'last_fetched': feed_cache["last_fetched"],
            'data': data
        })
    except Exception as e:
        return jsonify({
            'success': False,
            'error': str(e)
        }), 500

if __name__ == '__main__':
    # Run server locally on port 5000
    app.run(debug=True, port=5000)

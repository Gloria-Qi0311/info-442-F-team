import { useEffect, useState } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Link, useNavigate, useLocation, useSearchParams } from 'react-router-dom';
import { AttributionControl, MapContainer, Marker, TileLayer, Tooltip, ZoomControl } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { getMapListings, getOwnerPoints } from '../data/listings';
import { PICKUP_AREAS, pickupAreaName } from '../data/listingOptions';
import { usePickupAreas } from '../data/pickupAreas';
import { PlusIcon, TYPE_ICONS } from '../components/Icons';
import './MapPage.css';

// Issue 3.1: campus map with a marker for each active listing (F2.1–F2.3, LS2–LS3, NF1).
// Issue #11: keyword search and Borrow / Buy / Free filters (F2.4–F2.11, P5, NF2).

// Start zoomed so every pickup area fits on screen.
const CAMPUS_BOUNDS = PICKUP_AREAS.map((area) => [area.lat, area.lng]);

// Marker colors: blue = Borrow, orange = Buy, pink = Free.
// #90: Free used to be green, which blended into the green parks and lawns
// on the map. Pink stands out from the map and from the other two colors.
const TYPE_STYLES = {
  lend: { label: 'Borrow', color: '#1f5fa8' },
  sell: { label: 'Buy', color: '#c2620e' },
  give: { label: 'Free', color: '#be185d' },
};

// #94: keyboard users can Tab to a pin (Leaflet gives each one a tabindex)
// and press Enter or Space to open the item. The pin also gets the button
// role and a name like "Desk lamp, Borrow item" for screen readers.
function labelPin(event, listing) {
  const element = event.target.getElement();
  if (!element) return;
  const style = TYPE_STYLES[listing.type] || TYPE_STYLES.lend;
  element.setAttribute('role', 'button');
  element.setAttribute('aria-label', `${listing.title || 'Item'}, ${style.label} item`);
}

// Several listings can share one pickup area. Spread them in a small circle
// around the area so their markers don't sit exactly on top of each other.
function markerPosition(area, indexInArea, countInArea) {
  if (countInArea === 1) {
    return [area.lat, area.lng];
  }
  const angle = (2 * Math.PI * indexInArea) / countInArea;
  const spread = 0.00018;
  return [area.lat + spread * Math.sin(angle), area.lng + spread * Math.cos(angle)];
}

// Pairs each listing with its map position. Listings whose pickup area is
// unknown are left off the map.
function buildMarkers(listings, areas) {
  const byArea = {};
  listings.forEach((listing) => {
    if (!byArea[listing.pickupAreaId]) {
      byArea[listing.pickupAreaId] = [];
    }
    byArea[listing.pickupAreaId].push(listing);
  });

  const markers = [];
  areas.forEach((area) => {
    const inArea = byArea[area.id] || [];
    inArea.forEach((listing, i) => {
      markers.push({ listing, area, position: markerPosition(area, i, inArea.length) });
    });
  });
  return markers;
}

function formatPrice(price) {
  const value = Number(price);
  return Number.isInteger(value) ? `$${value}` : `$${value.toFixed(2)}`;
}

// "2027-02-28" -> "Feb 28, 2027" for the hover card.
function shortDate(value) {
  if (!value) return '';
  const date = new Date(`${value}T12:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

// Hover card on a pin: photo, name, type, price, pickup area, dates and owner.
// Leaflet also opens it when a keyboard user focuses the pin.
function PinCard({ listing, areaName }) {
  const type = TYPE_STYLES[listing.type] ? listing.type : 'lend';
  const Icon = TYPE_ICONS[type];
  return (
    <div className={`map-tip-card map-tip-${type}`}>
      {listing.photoUrl
        ? <img className="map-tip-photo" src={listing.photoUrl} alt="" />
        : <div className="map-tip-photo map-tip-no-photo"><Icon size={28} /></div>}
      <div className="map-tip-body">
        <div className="map-tip-row">
          <span className="map-tip-type"><Icon size={13} />{TYPE_STYLES[type].label}</span>
          {type === 'sell' && listing.price != null && <span className="map-tip-price">{formatPrice(listing.price)}</span>}
          {type === 'give' && <span className="map-tip-price">Free</span>}
        </div>
        <p className="map-tip-title">{listing.title || 'Untitled item'}</p>
        <p className="map-tip-meta">
          {[listing.condition, areaName].filter(Boolean).join(' · ')}
        </p>
        {listing.availableUntil && (
          <p className="map-tip-meta">
            Available {listing.availableFrom ? `${shortDate(listing.availableFrom)} – ` : 'until '}{shortDate(listing.availableUntil)}
          </p>
        )}
        {listing.ownerName && <p className="map-tip-owner">by {listing.ownerName}</p>}
        <p className="map-tip-hint">Click to view details</p>
      </div>
    </div>
  );
}

// Map pin: a round badge with the type icon. Buy pins also show the price.
const iconCache = {};
function pinIcon(listing) {
  const type = TYPE_STYLES[listing.type] ? listing.type : 'lend';
  const price = type === 'sell' && listing.price != null ? formatPrice(listing.price) : '';
  const key = `${type}|${price}`;
  if (!iconCache[key]) {
    const Icon = TYPE_ICONS[type];
    const svg = renderToStaticMarkup(<Icon size={16} />);
    iconCache[key] = L.divIcon({
      className: 'map-pin-wrap',
      iconSize: null,
      html: `<span class="map-pin map-pin-${type}${price ? ' has-price' : ''}">${svg}${price ? `<span>${price}</span>` : ''}</span>`,
    });
  }
  return iconCache[key];
}

export default function MapPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const pickupAreas = usePickupAreas();
  const [listings, setListings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [ownerPoints, setOwnerPoints] = useState({});
  const category = params.get('category');
  const keyword = params.get('q') || '';
  const [searchText, setSearchText] = useState(keyword);
  const mapReturn = `/map${location.search}`;

  useEffect(() => { setSearchText(keyword); }, [keyword]);

  function updateFilter(key, value) {
    setParams((current) => {
      const next = new URLSearchParams(current);
      if (value) next.set(key, value);
      else next.delete(key);
      return next;
    }, { replace: true });
  }

  useEffect(() => {
    let cancelled = false;
    getMapListings()
      .then((result) => {
        if (!cancelled) {
          setListings(result);
        }
        // Owner points are only used to order search results (P5). If they fail
        // to load, keep showing the map and fall back to the default order.
        return getOwnerPoints(result.map((listing) => listing.ownerId))
          .then((points) => {
            if (!cancelled) {
              setOwnerPoints(points);
            }
          })
          .catch((err) => {
            console.error('Could not load owner points for search order:', err);
          });
      })
      .catch((err) => {
        console.error('Could not load listings for the map:', err);
        if (!cancelled) {
          setError('Could not load items on the map. Please refresh and try again.');
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // F2.4–F2.7: clicking the selected category again deselects it.
  function toggleCategory(type) {
    updateFilter('category', category === type ? null : type);
  }

  function handleSearch(event) {
    event.preventDefault();
    updateFilter('q', searchText.trim());
  }

  // F2.8, F2.10: item name contains the keyword (ignoring case) and matches the category.
  const lowerKeyword = keyword.toLowerCase();
  const filtered = listings.filter(
    (listing) =>
      (!category || listing.type === category) &&
      (!lowerKeyword || (listing.title || '').toLowerCase().includes(lowerKeyword)),
  );
  const markers = buildMarkers(filtered, pickupAreas);

  // F2.9, P5: results list ordered by the owner's total points, highest first.
  // #95: the list also shows when only a category is selected.
  const filtering = Boolean(category || keyword);
  const results = filtering
    ? [...filtered].sort((a, b) => (ownerPoints[b.ownerId] || 0) - (ownerPoints[a.ownerId] || 0))
    : [];
  const resultsLabel = [keyword && `“${keyword}”`, category && TYPE_STYLES[category]?.label].filter(Boolean).join(' · ');

  return (
    <main className="page map-page">
      <h1 className="sr-only">Map</h1>

      <div className="map-frame">
        <MapContainer
          bounds={CAMPUS_BOUNDS}
          boundsOptions={{ padding: [40, 40], maxZoom: 16 }}
          zoomControl={false}
          attributionControl={false}
          className="campus-map"
        >
          <TileLayer
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          />
          <ZoomControl position="topright" />
          <AttributionControl position="bottomleft" prefix={false} />
          {/* F2.12–F2.14: clicking a marker (or pressing Enter on it, #94) opens the item details page */}
          {markers.map(({ listing, position }) => (
            <Marker
              key={listing.id}
              position={position}
              icon={pinIcon(listing)}
              keyboard
              eventHandlers={{
                add: (event) => labelPin(event, listing),
                click: () => navigate(`/listings/${listing.id}`, { state: { mapReturn } }),
                keydown: (event) => {
                  const { key } = event.originalEvent;
                  if (key === 'Enter' || key === ' ') {
                    event.originalEvent.preventDefault();
                    navigate(`/listings/${listing.id}`, { state: { mapReturn } });
                  }
                },
              }}
            >
              <Tooltip direction="top" offset={[0, -18]} opacity={1} className="map-tip">
                <PinCard listing={listing} areaName={pickupAreaName(listing.pickupAreaId, pickupAreas)} />
              </Tooltip>
            </Marker>
          ))}
        </MapContainer>
      </div>

      <div className="map-panel">
        <form className="map-search" onSubmit={handleSearch} role="search">
          <input
            type="search"
            value={searchText}
            onChange={(event) => {
              const value = event.target.value;
              setSearchText(value);
              if (!value.trim()) updateFilter('q', '');
            }}
            placeholder="Search items"
            aria-label="Search items by name"
          />
          <button type="submit">Search</button>
        </form>

        <div className="map-filters" role="group" aria-label="Filter by category">
          {Object.keys(TYPE_STYLES).map((type) => {
            const Icon = TYPE_ICONS[type];
            return (
              <button
                key={type}
                type="button"
                className={category === type ? `map-filter map-filter-${type} selected` : `map-filter map-filter-${type}`}
                aria-pressed={category === type}
                onClick={() => toggleCategory(type)}
              >
                <Icon size={16} />
                {TYPE_STYLES[type].label}
              </button>
            );
          })}
        </div>

        <ul className="map-legend" aria-label="Map legend">
          {Object.keys(TYPE_STYLES).map((type) => (
            <li key={type}>
              <span className="map-legend-dot" style={{ background: TYPE_STYLES[type].color }} />
              {TYPE_STYLES[type].label}
            </li>
          ))}
        </ul>

        {loading && <p className="map-status">Loading items…</p>}
        {error && <p className="error" role="alert">{error}</p>}
        {!loading && !error && listings.length === 0 && !filtering && (
          <p className="map-status">No items are available right now.</p>
        )}
        {/* F2.11 */}
        {!loading && !error && filtering && filtered.length === 0 && (
          <p className="map-status">No items found</p>
        )}

        {results.length > 0 && (
          <section className="map-results-panel" aria-label="Search results">
            <p className="map-results-count">
              {results.length === 1 ? '1 result' : `${results.length} results`}{resultsLabel && ` · ${resultsLabel}`}
            </p>
            <ul className="map-results">
              {results.map((listing) => {
                const type = TYPE_STYLES[listing.type] ? listing.type : 'lend';
                const Icon = TYPE_ICONS[type];
                return (
                  <li key={listing.id}>
                    <span className={`map-results-icon map-results-icon-${type}`}><Icon size={20} /></span>
                    <span className="map-results-text">
                      <Link to={`/listings/${listing.id}`} state={{ mapReturn }}>{listing.title}</Link>
                      <span className="map-results-meta">
                        {TYPE_STYLES[type].label}
                        {type === 'sell' && listing.price != null && ` · $${Number(listing.price).toFixed(2)}`}
                        {listing.pickupAreaId && ` · ${pickupAreaName(listing.pickupAreaId, pickupAreas)}`}
                      </span>
                    </span>
                  </li>
                );
              })}
            </ul>
          </section>
        )}
      </div>

      <Link to="/post" className="post-button">
        <PlusIcon size={20} />
        Post Items
      </Link>
    </main>
  );
}

"""API response/request schemas (SPEC §6.2)."""
from datetime import date, datetime

from pydantic import BaseModel


class PersonTag(BaseModel):
    person_id: str
    name: str
    source: str
    uncertain: bool
    # Face geometry (normalized centre + size), null for tags that carry no box. The
    # lightbox draws these so an existing region is visible while tagging a new one —
    # a labelled box sitting on a wall is a mis-tag you can see (SPEC §14).
    region_x: float | None = None
    region_y: float | None = None
    region_w: float | None = None
    region_h: float | None = None


class PhotoOut(BaseModel):
    """Grid item — light payload for the gallery."""
    id: int
    source_file: str
    caption: str | None
    date_raw: str | None
    date_start: date | None
    magazine_id: int | None
    slide_in_mag: int | None
    origin: str                 # slide|scan|digital (SPEC §11)
    thumb_url: str
    display_url: str            # sized derivative for the lightbox
    image_url: str
    visibility: str = "published"   # published|pending|culled (SPEC §15.6)
    sort_date: date | None = None       # timeline position (SPEC §12.5)
    date_precision: str | None = None   # day|month|season|year|approx


class PhotoDetail(PhotoOut):
    """Lightbox payload — full metadata + Dad's notes (SPEC §7.3)."""
    date_end: date | None
    original_subject: str | None
    notes: str | None
    validation: str | None
    place: "PlaceOut | None"
    magazine_id: int | None
    slide_in_mag: int | None
    batch: str | None = None            # scan provenance folder (SPEC §12.3)
    original_filename: str | None = None  # scan download filename
    back_url: str | None = None         # back-of-photo scan, when present (SPEC §12.8)
    people: list[PersonTag]
    events: list[str]


class PhotoMeta(BaseModel):
    """Library timeline bounds for the date slider (SPEC §12.8)."""
    year_min: int | None
    year_max: int | None


class FacetCount(BaseModel):
    key: str
    label: str
    count: int


class PhotoQueryResult(BaseModel):
    total: int
    page: int
    page_size: int
    photos: list[PhotoOut]
    # live per-facet counts for the current filter set (self-facet excluded)
    people_counts: list[FacetCount]
    event_counts: list[FacetCount]
    place_counts: list[FacetCount]   # all places in the result; drives rail live-counts + map pin filtering


class PersonOut(BaseModel):
    id: str
    name: str
    relationship: str | None          # derived relative to Steve (SPEC §3.3)
    photo_count: int
    representative_photo_id: int | None
    face_url: str | None = None        # cropped face thumbnail (SPEC §4.2)
    father_id: str | None = None
    mother_id: str | None = None
    spouse_id: str | None = None
    is_family: bool = True             # False = friend/other (SPEC §12.7)
    is_pet: bool = False               # person.notes == 'pet'


class EventOut(BaseModel):
    id: int
    name: str
    photo_count: int


class PlaceOut(BaseModel):
    id: str
    name: str
    region: str | None
    precision: str
    lat: float | None
    lon: float | None
    photo_count: int | None = None


class MagazineOut(BaseModel):
    id: int
    title: str | None
    span_label: str | None
    slide_count: int
    card_image_paths: list[str]


# ---- admin / contributions (SPEC §3.5) ----
class EventCreate(BaseModel):
    name: str


class EventRename(BaseModel):
    name: str


class EventMerge(BaseModel):
    into_id: int


class BulkEventReq(BaseModel):
    photo_ids: list[int]
    event_id: int
    op: str  # "add" | "remove"


class BulkPersonReq(BaseModel):
    photo_ids: list[int]
    person_id: str
    op: str  # "add" | "remove"


class BulkPlaceReq(BaseModel):
    photo_ids: list[int]
    place_id: str | None = None  # null = clear the place


class PlaceCreate(BaseModel):
    name: str
    region: str | None = None
    precision: str = "unknown"
    lat: float | None = None
    lon: float | None = None


class PlaceUpdate(BaseModel):
    name: str | None = None
    region: str | None = None
    precision: str | None = None
    lat: float | None = None
    lon: float | None = None


class PlaceMerge(BaseModel):
    into_id: str


class PhotoIdsReq(BaseModel):
    photo_ids: list[int]


class OutingEventReq(BaseModel):
    event_name: str | None = None


class RotateReq(BaseModel):
    degrees: int  # clockwise: 90 | 180 | 270


# ---- auth / users (SPEC §6.3, §10.5) ----
class MeOut(BaseModel):
    """The current viewer — drives frontend role gating."""
    email: str
    role: str                       # admin | contributor | viewer
    person_id: str | None           # linked tree person (per-viewer rooting)
    display_name: str | None
    theme: str = "system"           # light | dark | system (per-user UI pref)
    is_dev: bool = False            # True when CF Access is absent (enables dev switcher)


class VisitOut(BaseModel):
    """What is new since the viewer's previous visit (SPEC §16.7)."""
    new_since: datetime | None      # naive UTC; null on a first visit
    new_count: int


class MePatch(BaseModel):
    """Self-service viewer preferences (any role)."""
    theme: str | None = None        # light | dark | system


class PersonCreate(BaseModel):
    id: str                         # caller-supplied slug (validated server-side)
    canonical_name: str
    father_id: str | None = None
    mother_id: str | None = None
    spouse_id: str | None = None
    is_family: bool = True          # False = friend/other (SPEC §12.7)


class PersonRename(BaseModel):
    canonical_name: str
    is_family: bool | None = None   # optional non-family toggle (SPEC §12.7)
    is_pet: bool | None = None      # pets are never auto-tagged (SPEC §15.10)


class PersonLinksUpdate(BaseModel):
    father_id: str | None = None
    mother_id: str | None = None
    spouse_id: str | None = None


class PersonMerge(BaseModel):
    into_id: str


class CaptionReq(BaseModel):
    caption: str | None = None


class NotesReq(BaseModel):
    notes: str | None = None


class RepresentativeReq(BaseModel):
    photo_id: int | None = None     # null clears it


class FaceRegionReq(BaseModel):
    photo_id: int
    x: float                        # normalized face-box center + size (0..1)
    y: float
    w: float
    h: float
    # Opt-in, because this endpoint now serves two jobs. Picking someone's thumbnail
    # (SPEC §4.2) should set it; routinely boxing faces to feed the face index (§14)
    # must not, or every box drawn would silently reassign the person's thumbnail.
    set_representative: bool = False


class UsageReq(BaseModel):
    event_type: str                 # view | download | search
    target: str | None = None


class UsageStat(BaseModel):
    key: str
    label: str
    count: int


class UsageUser(BaseModel):
    email: str
    views: int
    downloads: int


class UsageStats(BaseModel):
    total_views: int
    total_downloads: int
    top_photos: list[UsageStat]     # most-viewed across all users
    per_user: list[UsageUser]       # per-user view/download subtotals
    recent: list[str]


class UserOut(BaseModel):
    id: int
    email: str
    display_name: str | None
    role: str
    person_id: str | None
    invited_at: datetime | None
    last_login: datetime | None


class UserCreate(BaseModel):
    """Pre-register a CF-Access email and set its role + tree link ("invite")."""
    email: str
    role: str = "viewer"
    person_id: str | None = None
    display_name: str | None = None


class UserUpdate(BaseModel):
    role: str | None = None
    person_id: str | None = None
    display_name: str | None = None

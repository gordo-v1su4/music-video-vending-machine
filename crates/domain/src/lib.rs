//! Pure project rules. Adapters supply verified media; no model can bypass these rules.
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashSet;
use utoipa::ToSchema;
use uuid::Uuid;

#[derive(Debug, thiserror::Error, PartialEq)]
pub enum DomainError {
    #[error("{0}")]
    Invalid(String),
    #[error("The project changed. Reload it before saving.")]
    Conflict,
}
type Result<T> = std::result::Result<T, DomainError>;
fn require(ok: bool, message: &str) -> Result<()> {
    if ok {
        Ok(())
    } else {
        Err(DomainError::Invalid(message.into()))
    }
}

#[derive(Clone, Debug, Serialize, Deserialize, ToSchema, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Master {
    pub asset_id: Uuid,
    pub duration_ms: u64,
    pub approved: bool,
}
#[derive(Clone, Debug, Serialize, Deserialize, ToSchema, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Section {
    pub id: Uuid,
    pub name: String,
    pub start_ms: u64,
    pub end_ms: u64,
    pub intent: String,
}
#[derive(Clone, Debug, Serialize, Deserialize, ToSchema, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum ReferenceRole {
    Exact,
    Inspiration,
}
#[derive(Clone, Debug, Serialize, Deserialize, ToSchema, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Reference {
    pub id: Uuid,
    pub asset_id: Uuid,
    pub name: String,
    pub role: ReferenceRole,
    pub description: String,
}
/// A persistent visual identity whose recognizable features stay stable across the video.
#[derive(Clone, Debug, Serialize, Deserialize, ToSchema, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Character {
    pub id: Uuid,
    pub name: String,
    pub description: String,
    pub looks: Vec<Look>,
}
/// An appearance variant of a Character. Each hair/costume combination is its own Look,
/// approved separately against its Character sheet before it can enter production.
#[derive(Clone, Debug, Serialize, Deserialize, ToSchema, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Look {
    pub id: Uuid,
    pub name: String,
    pub hair: String,
    pub costume: String,
    /// Character sheet: project references anchoring this Look for generation.
    pub sheet_reference_ids: Vec<Uuid>,
    pub approved: bool,
}
/// A persistent place whose layout, materials and light stay stable wherever it appears.
/// Its Location plate is approved separately before any shot set there is generated.
#[derive(Clone, Debug, Serialize, Deserialize, ToSchema, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Location {
    pub id: Uuid,
    pub name: String,
    pub description: String,
    /// Location plate: project references anchoring this Location for generation.
    pub plate_reference_ids: Vec<Uuid>,
    pub approved: bool,
}
/// One shot's place in the edit, in song time.
#[derive(Clone, Debug, Serialize, Deserialize, ToSchema, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CutSlot {
    pub start_ms: u64,
    pub end_ms: u64,
}
/// Where the edit cuts, from the song's cut map at the owner's density. Video prompts and the
/// edit take their shot timings from it.
#[derive(Clone, Debug, Serialize, Deserialize, ToSchema, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CutPlan {
    /// 10 (sparse, long shots) to 100 (dense, fast cutting).
    pub density_percent: u8,
    /// Consecutive shots covering the whole song.
    pub slots: Vec<CutSlot>,
}
/// One still of a storyboard, with the action it shows.
#[derive(Clone, Debug, Serialize, Deserialize, ToSchema, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct StoryboardFrame {
    pub id: Uuid,
    pub asset_id: Uuid,
    /// The action the frame shows.
    pub caption: String,
    /// The owner's note on this frame.
    #[serde(default)]
    pub comment: String,
}
/// A board of stills for one story section, for the owner's check only: never sent to a model.
/// Approval is the lock: an approved board keeps its frames until it is unlocked.
#[derive(Clone, Debug, Serialize, Deserialize, ToSchema, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Storyboard {
    pub section_id: Uuid,
    /// Grid columns, 2 to 4; frames read left to right, top to bottom.
    pub columns: u8,
    pub frames: Vec<StoryboardFrame>,
    pub approved: bool,
}
/// The Looks planned for one timed story section; empty means intentionally no Character.
#[derive(Clone, Debug, Serialize, Deserialize, ToSchema, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct LookAssignment {
    pub section_id: Uuid,
    pub look_ids: Vec<Uuid>,
}
#[derive(Clone, Debug, Serialize, Deserialize, ToSchema, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum BreakKind {
    Insertion,
    Cutout,
}
#[derive(Clone, Debug, Serialize, Deserialize, ToSchema, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AudioBreak {
    pub id: Uuid,
    pub kind: BreakKind,
    pub song_start_ms: u64,
    pub duration_ms: u64,
    pub asset_id: Option<Uuid>,
}
#[derive(Clone, Debug, Serialize, Deserialize, ToSchema, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum ShotStatus {
    Gap,
    Candidate,
    Accepted,
}
#[derive(Clone, Debug, Serialize, Deserialize, ToSchema, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Shot {
    pub id: Uuid,
    pub section_id: Uuid,
    pub start_ms: u64,
    pub end_ms: u64,
    pub intent: String,
    pub pinned: bool,
    pub candidate_asset_id: Option<Uuid>,
    pub status: ShotStatus,
    pub attempts: u8,
}
#[derive(Clone, Debug, Serialize, Deserialize, ToSchema, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum RevisionStatus {
    Candidate,
    Active,
    Rejected,
    Archived,
}
#[derive(Clone, Debug, Serialize, Deserialize, ToSchema, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct EditRevision {
    pub id: Uuid,
    pub label: String,
    pub parent_id: Option<Uuid>,
    pub approval_fingerprint: String,
    pub status: RevisionStatus,
    pub shots: Vec<Shot>,
}
#[derive(Clone, Debug, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct Approval {
    pub fingerprint: String,
    pub local_attempts_per_shot: u8,
}
#[derive(Clone, Debug, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct Project {
    pub id: Uuid,
    pub name: String,
    pub revision: u64,
    pub master: Option<Master>,
    /// One sentence that sums up the film; shown above the treatment.
    #[serde(default)]
    pub logline: String,
    pub treatment: String,
    #[serde(default)]
    pub lyrics: Option<LyricsContext>,
    /// Corrections to transcribed lyric lines. Not part of the approval fingerprint: fixing a word is not a story change.
    #[serde(default)]
    pub lyric_edits: Vec<LyricEdit>,
    /// Automatic transcript cues (summary, topics, intent, sentiment) the owner crossed out as wrong; they are not used.
    #[serde(default)]
    pub crossed_cues: Vec<CrossedCue>,
    pub sections: Vec<Section>,
    pub references: Vec<Reference>,
    #[serde(default)]
    pub characters: Vec<Character>,
    #[serde(default)]
    pub look_assignments: Vec<LookAssignment>,
    #[serde(default)]
    pub locations: Vec<Location>,
    #[serde(default)]
    pub storyboards: Vec<Storyboard>,
    #[serde(default)]
    pub cut_plan: Option<CutPlan>,
    /// References the owner has opened at full size in the app. A sheet or plate is approved
    /// only after this review; it records looking, and is not part of what production approves.
    #[serde(default)]
    pub reviewed_reference_ids: Vec<Uuid>,
    pub breaks: Vec<AudioBreak>,
    pub shots: Vec<Shot>,
    pub revisions: Vec<EditRevision>,
    pub active_revision_id: Option<Uuid>,
    pub production_approval: Option<Approval>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

/// One of the automatic cues a transcript comes with.
#[derive(Clone, Copy, Debug, Serialize, Deserialize, ToSchema, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum TranscriptCue {
    Summary,
    Topics,
    Intent,
    Sentiment,
}

/// A transcript cue the owner crossed out for one audio file.
#[derive(Clone, Debug, Serialize, Deserialize, ToSchema, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CrossedCue {
    pub asset_id: Uuid,
    pub cue: TranscriptCue,
}

/// The owner's fix for one misheard line of a transcript: the line that starts at `start_ms` in that audio.
#[derive(Clone, Debug, Serialize, Deserialize, ToSchema, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct LyricEdit {
    pub asset_id: Uuid,
    pub start_ms: u64,
    pub text: String,
}

#[derive(Clone, Debug, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct LyricsContext {
    pub text: String,
    pub source_name: String,
    /// Explicit assertion that this audio shares the master's zero point and duration.
    pub aligned_asset_id: Option<Uuid>,
}

#[derive(Clone, Debug, Serialize, Deserialize, ToSchema)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum Action {
    SetTreatment {
        text: String,
    },
    SetLogline {
        text: String,
    },
    SetLyrics {
        lyrics: Option<LyricsContext>,
    },
    /// Mark one of an audio file's automatic transcript cues as wrong (or take that back).
    CrossOutCue {
        #[serde(rename = "assetId")]
        asset_id: Uuid,
        cue: TranscriptCue,
        crossed: bool,
    },
    /// Fix one transcribed lyric line; empty text goes back to what was heard.
    SetLyricLine {
        #[serde(rename = "assetId")]
        asset_id: Uuid,
        #[serde(rename = "startMs")]
        start_ms: u64,
        text: String,
    },
    SetMaster {
        #[serde(rename = "assetId")]
        asset_id: Uuid,
        #[serde(rename = "durationMs")]
        duration_ms: u64,
    },
    ApproveMaster,
    SetSections {
        sections: Vec<Section>,
    },
    AddReference {
        reference: Reference,
    },
    /// Drop a reference no Character sheet or Location plate still lists.
    RemoveReference {
        #[serde(rename = "referenceId")]
        reference_id: Uuid,
    },
    /// Record that the owner opened this reference at full size in the app.
    ReviewReference {
        #[serde(rename = "referenceId")]
        reference_id: Uuid,
    },
    SetCharacters {
        characters: Vec<Character>,
    },
    ApproveLook {
        #[serde(rename = "lookId")]
        look_id: Uuid,
    },
    SetLookAssignments {
        assignments: Vec<LookAssignment>,
    },
    SetLocations {
        locations: Vec<Location>,
    },
    ApproveLocation {
        #[serde(rename = "locationId")]
        location_id: Uuid,
    },
    /// Replace one section's storyboard.
    SetStoryboard {
        storyboard: Storyboard,
    },
    ApproveStoryboard {
        #[serde(rename = "sectionId")]
        section_id: Uuid,
    },
    /// Save where the edit cuts.
    SetCutPlan {
        #[serde(rename = "cutPlan")]
        cut_plan: CutPlan,
    },
    SetBreaks {
        breaks: Vec<AudioBreak>,
    },
    ApproveProduction {
        #[serde(rename = "localAttemptsPerShot")]
        local_attempts_per_shot: u8,
    },
    SetShots {
        shots: Vec<Shot>,
    },
    PinShot {
        #[serde(rename = "shotId")]
        shot_id: Uuid,
        pinned: bool,
    },
    CreateRevision {
        label: String,
        shots: Vec<Shot>,
    },
    KeepRevision {
        #[serde(rename = "revisionId")]
        revision_id: Uuid,
    },
    RejectRevision {
        #[serde(rename = "revisionId")]
        revision_id: Uuid,
    },
    RestoreRevision {
        #[serde(rename = "revisionId")]
        revision_id: Uuid,
    },
}

impl Project {
    pub fn new(name: String) -> Result<Self> {
        require(
            !name.trim().is_empty() && name.len() <= 160,
            "Name must contain 1–160 bytes.",
        )?;
        let now = Utc::now();
        Ok(Self {
            id: Uuid::new_v4(),
            name: name.trim().into(),
            revision: 0,
            master: None,
            logline: String::new(),
            lyric_edits: Vec::new(),
            crossed_cues: Vec::new(),
            treatment: String::new(),
            lyrics: None,
            sections: vec![],
            references: vec![],
            characters: vec![],
            look_assignments: vec![],
            locations: vec![],
            storyboards: vec![],
            cut_plan: None,
            reviewed_reference_ids: vec![],
            breaks: vec![],
            shots: vec![],
            revisions: vec![],
            active_revision_id: None,
            production_approval: None,
            created_at: now,
            updated_at: now,
        })
    }
    pub fn duration_ms(&self) -> u64 {
        self.master.as_ref().map_or(0, |m| m.duration_ms)
    }
    pub fn approval_fingerprint(&self) -> String {
        let mut content = serde_json::json!({"master":self.master,"treatment":self.treatment,
            "sections":self.sections,"references":self.references,"breaks":self.breaks,"route":"local"});
        // An empty logline leaves older approvals as they were.
        if !self.logline.is_empty() {
            content["logline"] = serde_json::json!(self.logline);
        }
        // Preserve existing approvals for projects created before lyric context existed.
        if let Some(lyrics) = &self.lyrics {
            content["lyrics"] = serde_json::json!(lyrics);
        }
        // Likewise for projects created before Characters and Looks were modeled (R05, R19).
        if !self.characters.is_empty() || !self.look_assignments.is_empty() {
            content["characters"] = serde_json::json!(self.characters);
            content["lookAssignments"] = serde_json::json!(self.look_assignments);
        }
        // Likewise for projects created before Locations were modeled.
        if !self.locations.is_empty() {
            content["locations"] = serde_json::json!(self.locations);
        }
        // Likewise for projects created before storyboards were modeled.
        if !self.storyboards.is_empty() {
            content["storyboards"] = serde_json::json!(self.storyboards);
        }
        // Likewise for projects created before cut timing was saved.
        if let Some(plan) = &self.cut_plan {
            content["cutPlan"] = serde_json::json!(plan);
        }
        format!("{:x}", Sha256::digest(content.to_string().as_bytes()))
    }
    /// Whether the owner crossed out this cue of this audio file's transcript.
    pub fn is_crossed(&self, asset_id: Uuid, cue: TranscriptCue) -> bool {
        self.crossed_cues
            .iter()
            .any(|c| c.asset_id == asset_id && c.cue == cue)
    }

    pub fn production_approved(&self) -> bool {
        self.production_approval
            .as_ref()
            .is_some_and(|a| a.fingerprint == self.approval_fingerprint())
    }
    /// Apply to a clone so a validation error never partially changes the caller's state.
    pub fn apply(&self, expected_revision: u64, action: Action) -> Result<Self> {
        if self.revision != expected_revision {
            return Err(DomainError::Conflict);
        }
        let mut next = self.clone();
        next.apply_inner(action)?;
        if next.approval_fingerprint() != self.approval_fingerprint() {
            next.production_approval = None;
        }
        next.revision = next
            .revision
            .checked_add(1)
            .ok_or_else(|| DomainError::Invalid("Revision overflow".into()))?;
        next.updated_at = Utc::now();
        Ok(next)
    }
    fn apply_inner(&mut self, action: Action) -> Result<()> {
        match action {
            Action::CrossOutCue {
                asset_id,
                cue,
                crossed,
            } => {
                self.crossed_cues
                    .retain(|c| !(c.asset_id == asset_id && c.cue == cue));
                if crossed {
                    self.crossed_cues.push(CrossedCue { asset_id, cue });
                }
            }
            Action::SetLyricLine {
                asset_id,
                start_ms,
                text,
            } => {
                let text = text.trim().to_string();
                require(
                    text.chars().count() <= 500,
                    "A lyric line can be at most 500 characters.",
                )?;
                self.lyric_edits
                    .retain(|e| !(e.asset_id == asset_id && e.start_ms == start_ms));
                if !text.is_empty() {
                    require(
                        self.lyric_edits.len() < 2_000,
                        "Too many lyric fixes on this project.",
                    )?;
                    self.lyric_edits.push(LyricEdit {
                        asset_id,
                        start_ms,
                        text,
                    });
                }
            }
            Action::SetLyrics { lyrics } => {
                if let Some(value) = &lyrics {
                    require(
                        value.text.len() <= 100_000 && value.source_name.len() <= 255,
                        "Lyric reference is too long.",
                    )?;
                    require(
                        value.aligned_asset_id.is_none() || self.master.is_some(),
                        "Choose a master before aligning lyrics.",
                    )?;
                }
                self.lyrics = lyrics;
            }
            Action::SetLogline { text } => {
                require(
                    text.chars().count() <= 200,
                    "Keep the logline to one sentence (200 characters).",
                )?;
                self.logline = text;
            }
            Action::SetTreatment { text } => {
                require(text.len() <= 100_000, "Treatment is too long.")?;
                self.treatment = text;
            }
            Action::SetMaster {
                asset_id,
                duration_ms,
            } => {
                require(
                    duration_ms > 0 && duration_ms <= 3_600_000,
                    "Master must be between zero and one hour.",
                )?;
                // Picking the current song again is not a change.
                if self
                    .master
                    .as_ref()
                    .is_some_and(|m| m.asset_id == asset_id && m.duration_ms == duration_ms)
                {
                    return Ok(());
                }
                require(
                    self.active_revision_id.is_none() && self.revisions.is_empty(),
                    "Create a new project for a different master after editing has begun.",
                )?;
                // A new song clears the sections and their boards: never while a board is locked.
                let locked: Vec<String> = self
                    .sections
                    .iter()
                    .filter(|s| {
                        self.storyboards
                            .iter()
                            .any(|b| b.section_id == s.id && b.approved)
                    })
                    .map(|s| format!("{} ({}–{})", s.name, clock(s.start_ms), clock(s.end_ms)))
                    .collect();
                if !locked.is_empty() {
                    return Err(DomainError::Invalid(format!(
                        "A different song would delete every section and the locked storyboards for {}. Unlock them on the Storyboard screen first, or keep this song.",
                        locked.join(", ")
                    )));
                }
                self.master = Some(Master {
                    asset_id,
                    duration_ms,
                    approved: false,
                });
                if let Some(lyrics) = &mut self.lyrics {
                    lyrics.aligned_asset_id = None;
                }
                self.sections.clear();
                self.look_assignments.clear();
                self.storyboards.clear();
                self.cut_plan = None;
                self.breaks.clear();
                self.shots.clear();
            }
            Action::ApproveMaster => {
                let master = self
                    .master
                    .as_mut()
                    .ok_or_else(|| DomainError::Invalid("Choose a master first.".into()))?;
                master.approved = true;
            }
            Action::SetSections { sections } => {
                require(
                    self.shots.is_empty() && self.revisions.is_empty(),
                    "Section restructuring after shot planning requires a new project in this foundation release.",
                )?;
                validate_sections(&sections, self.duration_ms())?;
                // A section change never deletes a locked storyboard: the owner unlocks it first.
                let lost: Vec<String> = self
                    .sections
                    .iter()
                    .filter(|s| {
                        !sections.iter().any(|n| n.id == s.id)
                            && self
                                .storyboards
                                .iter()
                                .any(|b| b.section_id == s.id && b.approved)
                    })
                    .map(|s| format!("{} ({}–{})", s.name, clock(s.start_ms), clock(s.end_ms)))
                    .collect();
                if !lost.is_empty() {
                    return Err(DomainError::Invalid(format!(
                        "This change would delete the locked storyboard for {}. Unlock it on the Storyboard screen, or keep that section.",
                        lost.join(", ")
                    )));
                }
                // Surviving sections keep their Looks; new sections need an explicit assignment.
                self.look_assignments
                    .retain(|a| sections.iter().any(|s| s.id == a.section_id));
                self.storyboards
                    .retain(|b| sections.iter().any(|s| s.id == b.section_id));
                self.sections = sections;
            }
            Action::AddReference { reference } => {
                require(
                    !reference.name.trim().is_empty()
                        && reference.name.len() <= 160
                        && reference.description.len() <= 10_000,
                    "Invalid reference text.",
                )?;
                require(
                    !self.references.iter().any(|r| r.id == reference.id),
                    "Reference ID already exists.",
                )?;
                require(
                    self.references.len() < 100,
                    "At most 100 references are supported.",
                )?;
                self.references.push(reference);
            }
            Action::RemoveReference { reference_id } => {
                require(
                    self.references.iter().any(|r| r.id == reference_id),
                    "Unknown reference.",
                )?;
                let mut users: Vec<String> = self
                    .characters
                    .iter()
                    .flat_map(|c| {
                        c.looks
                            .iter()
                            .filter(|l| l.sheet_reference_ids.contains(&reference_id))
                            .map(move |l| format!("{}'s {} sheet", c.name, l.name))
                    })
                    .collect();
                users.extend(
                    self.locations
                        .iter()
                        .filter(|l| l.plate_reference_ids.contains(&reference_id))
                        .map(|l| format!("the {} plate", l.name)),
                );
                if !users.is_empty() {
                    return Err(DomainError::Invalid(format!(
                        "This reference is used by {}. Take it off there first.",
                        users.join(", ")
                    )));
                }
                self.references.retain(|r| r.id != reference_id);
                self.reviewed_reference_ids.retain(|id| *id != reference_id);
            }
            Action::ReviewReference { reference_id } => {
                require(
                    self.references.iter().any(|r| r.id == reference_id),
                    "Unknown reference.",
                )?;
                if !self.reviewed_reference_ids.contains(&reference_id) {
                    self.reviewed_reference_ids.push(reference_id);
                }
            }
            Action::SetCharacters { characters } => {
                self.validate_characters(&characters)?;
                self.characters = characters;
            }
            Action::ApproveLook { look_id } => {
                let references = &self.references;
                let reviewed = &self.reviewed_reference_ids;
                let look = self
                    .characters
                    .iter_mut()
                    .flat_map(|c| c.looks.iter_mut())
                    .find(|l| l.id == look_id)
                    .ok_or_else(|| DomainError::Invalid("Unknown Look.".into()))?;
                require(
                    !look.hair.trim().is_empty() && !look.costume.trim().is_empty(),
                    "Describe the Look's hair and costume before approval.",
                )?;
                require(
                    look.sheet_reference_ids.iter().any(|id| {
                        references
                            .iter()
                            .any(|r| r.id == *id && r.role == ReferenceRole::Exact)
                    }),
                    "A Look's Character sheet needs at least one exact-match reference.",
                )?;
                require(
                    look.sheet_reference_ids
                        .iter()
                        .all(|id| reviewed.contains(id)),
                    "Open the Character sheet at full size before approving it.",
                )?;
                look.approved = true;
            }
            Action::SetLookAssignments { assignments } => {
                self.validate_look_assignments(&assignments)?;
                self.look_assignments = assignments;
            }
            Action::SetLocations { locations } => {
                self.validate_locations(&locations)?;
                self.locations = locations;
            }
            Action::ApproveLocation { location_id } => {
                let references = &self.references;
                let reviewed = &self.reviewed_reference_ids;
                let location = self
                    .locations
                    .iter_mut()
                    .find(|l| l.id == location_id)
                    .ok_or_else(|| DomainError::Invalid("Unknown Location.".into()))?;
                require(
                    !location.description.trim().is_empty(),
                    "Describe the Location's layout, materials and light before approval.",
                )?;
                require(
                    location.plate_reference_ids.iter().any(|id| {
                        references
                            .iter()
                            .any(|r| r.id == *id && r.role == ReferenceRole::Exact)
                    }),
                    "A Location plate needs at least one exact-match reference.",
                )?;
                require(
                    location
                        .plate_reference_ids
                        .iter()
                        .all(|id| reviewed.contains(id)),
                    "Open the Location plate at full size before approving it.",
                )?;
                location.approved = true;
            }
            Action::SetStoryboard { storyboard } => {
                require(
                    self.sections.iter().any(|s| s.id == storyboard.section_id),
                    "Unknown section for this storyboard.",
                )?;
                require(
                    (2..=4).contains(&storyboard.columns),
                    "A storyboard layout has 2 to 4 columns.",
                )?;
                require(
                    storyboard.frames.len() <= 16,
                    "A storyboard holds at most 16 frames.",
                )?;
                require(
                    storyboard
                        .frames
                        .iter()
                        .all(|f| f.caption.len() <= 500 && f.comment.len() <= 2000),
                    "A frame caption is at most 500 characters and a comment 2,000.",
                )?;
                require(
                    storyboard
                        .frames
                        .iter()
                        .map(|f| f.id)
                        .collect::<HashSet<_>>()
                        .len()
                        == storyboard.frames.len(),
                    "Duplicate storyboard frame ID.",
                )?;
                // Approval cannot be written directly: only an unchanged approved board keeps it.
                require(
                    !storyboard.approved || self.storyboards.contains(&storyboard),
                    "A new or changed storyboard needs its own approval.",
                )?;
                self.storyboards
                    .retain(|b| b.section_id != storyboard.section_id);
                self.storyboards.push(storyboard);
            }
            Action::ApproveStoryboard { section_id } => {
                let board = self
                    .storyboards
                    .iter_mut()
                    .find(|b| b.section_id == section_id)
                    .ok_or_else(|| {
                        DomainError::Invalid("No storyboard for this section.".into())
                    })?;
                require(
                    !board.frames.is_empty(),
                    "Add frames before locking the storyboard.",
                )?;
                board.approved = true;
            }
            Action::SetCutPlan { cut_plan } => {
                require(
                    (10..=100).contains(&cut_plan.density_percent),
                    "Cut density must be between 10 and 100 percent.",
                )?;
                require(
                    !cut_plan.slots.is_empty() && cut_plan.slots.len() <= 3000,
                    "A cut plan holds 1 to 3,000 shots.",
                )?;
                require(
                    cut_plan.slots.iter().all(|s| s.end_ms >= s.start_ms + 200),
                    "Every shot must last at least 200 ms.",
                )?;
                require(
                    cut_plan.slots.first().unwrap().start_ms == 0
                        && cut_plan.slots.last().unwrap().end_ms == self.duration_ms()
                        && cut_plan
                            .slots
                            .windows(2)
                            .all(|w| w[0].end_ms == w[1].start_ms),
                    "Cut timing must cover the whole song with no gaps.",
                )?;
                self.cut_plan = Some(cut_plan);
            }
            Action::SetBreaks { breaks } => {
                validate_breaks(&breaks, self.duration_ms())?;
                self.breaks = breaks;
            }
            Action::ApproveProduction {
                local_attempts_per_shot,
            } => {
                require(
                    self.master.as_ref().is_some_and(|m| m.approved),
                    "Approve the master first.",
                )?;
                require(
                    !self.treatment.trim().is_empty(),
                    "Describe the story before approval.",
                )?;
                validate_sections(&self.sections, self.duration_ms())?;
                require(
                    !self.sections.is_empty()
                        && self.sections.first().unwrap().start_ms == 0
                        && self.sections.last().unwrap().end_ms == self.duration_ms(),
                    "Sections must cover the complete song.",
                )?;
                require(
                    self.sections
                        .windows(2)
                        .all(|w| w[0].end_ms == w[1].start_ms),
                    "Sections contain a gap.",
                )?;
                self.validate_look_plan()?;
                require(
                    self.locations.iter().all(|l| l.approved),
                    "Every Location plate must be approved.",
                )?;
                // Once storyboarding starts, every section needs an approved board.
                require(
                    self.storyboards.is_empty()
                        || self.sections.iter().all(|s| {
                            self.storyboards
                                .iter()
                                .any(|b| b.section_id == s.id && b.approved)
                        }),
                    "Every section needs an approved storyboard.",
                )?;
                require(
                    local_attempts_per_shot == 3,
                    "The local allowance is one attempt plus two replacements.",
                )?;
                self.production_approval = Some(Approval {
                    fingerprint: self.approval_fingerprint(),
                    local_attempts_per_shot,
                });
            }
            Action::SetShots { shots } => {
                require(
                    self.production_approved(),
                    "Approve current production inputs first.",
                )?;
                require(
                    self.active_revision_id.is_none(),
                    "Create a candidate revision to change an active cut.",
                )?;
                self.validate_shots(&shots)?;
                self.protect_pins(&shots)?;
                self.shots = shots;
            }
            Action::PinShot { shot_id, pinned } => {
                let shot = self
                    .shots
                    .iter_mut()
                    .find(|s| s.id == shot_id)
                    .ok_or_else(|| DomainError::Invalid("Unknown shot.".into()))?;
                shot.pinned = pinned;
            }
            Action::CreateRevision { label, shots } => {
                self.add_candidate(label, shots)?;
            }
            Action::KeepRevision { revision_id } => {
                require(
                    self.production_approved(),
                    "Approve current production inputs first.",
                )?;
                let candidate = self
                    .revisions
                    .iter()
                    .find(|r| r.id == revision_id && r.status == RevisionStatus::Candidate)
                    .ok_or_else(|| DomainError::Invalid("Only a candidate can be kept.".into()))?
                    .clone();
                require(
                    candidate.approval_fingerprint == self.approval_fingerprint(),
                    "This candidate belongs to an earlier direction. Create a new candidate.",
                )?;
                self.validate_shots(&candidate.shots)?;
                self.protect_pins(&candidate.shots)?;
                for r in &mut self.revisions {
                    if r.status == RevisionStatus::Active {
                        r.status = RevisionStatus::Archived;
                    }
                    if r.id == revision_id {
                        r.status = RevisionStatus::Active;
                    }
                }
                self.shots = candidate.shots;
                self.active_revision_id = Some(revision_id);
            }
            Action::RejectRevision { revision_id } => {
                let r = self
                    .revisions
                    .iter_mut()
                    .find(|r| r.id == revision_id && r.status == RevisionStatus::Candidate)
                    .ok_or_else(|| {
                        DomainError::Invalid("Only a candidate can be rejected.".into())
                    })?;
                r.status = RevisionStatus::Rejected;
            }
            Action::RestoreRevision { revision_id } => {
                let old = self
                    .revisions
                    .iter()
                    .find(|r| r.id == revision_id)
                    .ok_or_else(|| DomainError::Invalid("Unknown revision.".into()))?
                    .clone();
                require(
                    old.approval_fingerprint == self.approval_fingerprint(),
                    "This revision belongs to an earlier direction and cannot be restored under the current approval.",
                )?;
                self.add_candidate(format!("Restore {}", old.label), old.shots)?;
            }
        }
        Ok(())
    }
    fn add_candidate(&mut self, label: String, shots: Vec<Shot>) -> Result<()> {
        require(
            self.production_approved(),
            "Approve current production inputs first.",
        )?;
        require(
            !label.trim().is_empty() && label.len() <= 200,
            "Revision label must contain 1–200 bytes.",
        )?;
        require(self.revisions.len() < 500, "Revision limit reached.")?;
        self.validate_shots(&shots)?;
        self.protect_pins(&shots)?;
        self.revisions.push(EditRevision {
            id: Uuid::new_v4(),
            label,
            parent_id: self.active_revision_id,
            approval_fingerprint: self.approval_fingerprint(),
            status: RevisionStatus::Candidate,
            shots,
        });
        Ok(())
    }
    fn looks(&self) -> impl Iterator<Item = (&Character, &Look)> {
        self.characters
            .iter()
            .flat_map(|c| c.looks.iter().map(move |l| (c, l)))
    }
    fn validate_characters(&self, characters: &[Character]) -> Result<()> {
        require(
            characters.len() <= 50,
            "At most 50 Characters are supported.",
        )?;
        let mut ids = HashSet::new();
        for c in characters {
            require(ids.insert(c.id), "Duplicate Character or Look ID.")?;
            require(
                !c.name.trim().is_empty() && c.name.len() <= 160 && c.description.len() <= 10_000,
                "Invalid Character text.",
            )?;
            require(c.looks.len() <= 20, "At most 20 Looks per Character.")?;
            for look in &c.looks {
                require(ids.insert(look.id), "Duplicate Character or Look ID.")?;
                require(
                    !look.name.trim().is_empty()
                        && look.name.len() <= 160
                        && look.hair.len() <= 10_000
                        && look.costume.len() <= 10_000,
                    "Invalid Look text.",
                )?;
                require(
                    look.sheet_reference_ids.len() <= 20
                        && look
                            .sheet_reference_ids
                            .iter()
                            .collect::<HashSet<_>>()
                            .len()
                            == look.sheet_reference_ids.len()
                        && look
                            .sheet_reference_ids
                            .iter()
                            .all(|id| self.references.iter().any(|r| r.id == *id)),
                    "A Character sheet must list up to 20 distinct project references.",
                )?;
                // Approval cannot be written directly: only an unchanged approved Look keeps it.
                require(
                    !look.approved
                        || self
                            .looks()
                            .any(|(old_c, old)| old_c.id == c.id && old == look),
                    "A new or changed Look needs its own approval.",
                )?;
            }
        }
        for a in &self.look_assignments {
            for look_id in &a.look_ids {
                require(
                    characters
                        .iter()
                        .any(|c| c.looks.iter().any(|l| l.id == *look_id)),
                    "Unassign a Look before removing it.",
                )?;
            }
        }
        // A Look moved to another Character would silently change assigned identities.
        for (c, look) in self.looks() {
            require(
                characters
                    .iter()
                    .all(|nc| nc.id == c.id || nc.looks.iter().all(|l| l.id != look.id)),
                "A Look cannot move to a different Character.",
            )?;
        }
        Ok(())
    }
    fn validate_locations(&self, locations: &[Location]) -> Result<()> {
        require(locations.len() <= 50, "At most 50 Locations are supported.")?;
        let mut ids = HashSet::new();
        for l in locations {
            require(ids.insert(l.id), "Duplicate Location ID.")?;
            require(
                !l.name.trim().is_empty() && l.name.len() <= 160 && l.description.len() <= 10_000,
                "Invalid Location text.",
            )?;
            require(
                l.plate_reference_ids.len() <= 20
                    && l.plate_reference_ids.iter().collect::<HashSet<_>>().len()
                        == l.plate_reference_ids.len()
                    && l.plate_reference_ids
                        .iter()
                        .all(|id| self.references.iter().any(|r| r.id == *id)),
                "A Location plate must list up to 20 distinct project references.",
            )?;
            // Approval cannot be written directly: only an unchanged approved Location keeps it.
            require(
                !l.approved || self.locations.iter().any(|old| old == l),
                "A new or changed Location needs its own approval.",
            )?;
        }
        Ok(())
    }
    fn validate_look_assignments(&self, assignments: &[LookAssignment]) -> Result<()> {
        let mut sections = HashSet::new();
        for a in assignments {
            require(
                sections.insert(a.section_id) && self.sections.iter().any(|s| s.id == a.section_id),
                "Each assignment needs a distinct known section.",
            )?;
            let mut characters = HashSet::new();
            for look_id in &a.look_ids {
                let (c, _) = self
                    .looks()
                    .find(|(_, l)| l.id == *look_id)
                    .ok_or_else(|| DomainError::Invalid("Unknown Look.".into()))?;
                // Identity, hair and costume stay continuous within a planned section.
                require(
                    characters.insert(c.id),
                    "Assign at most one Look per Character in a section.",
                )?;
            }
        }
        Ok(())
    }
    fn validate_look_plan(&self) -> Result<()> {
        if self.characters.is_empty() {
            return Ok(());
        }
        require(
            self.sections
                .iter()
                .all(|s| self.look_assignments.iter().any(|a| a.section_id == s.id)),
            "Assign Looks, or explicitly none, to every section before approval.",
        )?;
        require(
            self.look_assignments.iter().all(|a| {
                a.look_ids
                    .iter()
                    .all(|id| self.looks().any(|(_, l)| l.id == *id && l.approved))
            }),
            "Every assigned Look must be approved.",
        )
    }
    fn protect_pins(&self, shots: &[Shot]) -> Result<()> {
        for pinned in self.shots.iter().filter(|s| s.pinned) {
            require(
                shots.iter().any(|s| s == pinned),
                "Unpin a protected shot before changing it.",
            )?;
        }
        Ok(())
    }
    fn validate_shots(&self, shots: &[Shot]) -> Result<()> {
        require(shots.len() <= 1000, "Shot limit reached.")?;
        let mut ids = HashSet::new();
        let mut previous_end = 0;
        for shot in shots {
            require(ids.insert(shot.id), "Duplicate shot ID.")?;
            let section = self
                .sections
                .iter()
                .find(|s| s.id == shot.section_id)
                .ok_or_else(|| DomainError::Invalid("Unknown shot section.".into()))?;
            require(
                shot.start_ms >= previous_end
                    && shot.start_ms >= section.start_ms
                    && shot.end_ms <= section.end_ms
                    && shot.end_ms > shot.start_ms,
                "Shot ranges must be ordered, non-overlapping and within their section.",
            )?;
            require(
                shot.intent.len() <= 10_000 && shot.attempts <= 3,
                "Invalid shot intent or attempt count.",
            )?;
            require(
                shot.status == ShotStatus::Gap || shot.candidate_asset_id.is_some(),
                "Candidate and accepted shots need a media asset.",
            )?;
            previous_end = shot.end_ms;
        }
        Ok(())
    }
    /// Coverage prerequisite only; media/QC and insertion coverage are separate export gates.
    pub fn validate_export_coverage(&self, start_ms: u64, end_ms: u64) -> Result<()> {
        require(
            self.production_approved(),
            "Production approval is stale or missing.",
        )?;
        if let Some(active_id) = self.active_revision_id {
            require(
                self.revisions.iter().any(|r| {
                    r.id == active_id && r.approval_fingerprint == self.approval_fingerprint()
                }),
                "The active cut belongs to an earlier production approval.",
            )?;
        }
        require(
            start_ms < end_ms && end_ms <= self.duration_ms(),
            "Invalid export range.",
        )?;
        let mut cursor = start_ms;
        for s in &self.shots {
            if s.end_ms <= start_ms || s.start_ms >= end_ms {
                continue;
            }
            require(
                s.start_ms <= cursor
                    && s.status == ShotStatus::Accepted
                    && s.candidate_asset_id.is_some(),
                "Export contains a coverage gap or unaccepted shot.",
            )?;
            cursor = s.end_ms.min(end_ms);
        }
        require(cursor == end_ms, "Export contains a coverage gap.")
    }
}

/// Song time as m:ss, the way the app shows it.
fn clock(ms: u64) -> String {
    let s = ms / 1000;
    format!("{}:{:02}", s / 60, s % 60)
}
fn validate_sections(sections: &[Section], duration: u64) -> Result<()> {
    require(sections.len() <= 200, "Section limit reached.")?;
    let mut ids = HashSet::new();
    let mut previous_end = 0;
    for s in sections {
        require(ids.insert(s.id), "Duplicate section ID.")?;
        require(
            !s.name.trim().is_empty() && s.name.len() <= 160 && s.intent.len() <= 10_000,
            "Invalid section text.",
        )?;
        require(
            s.start_ms >= previous_end && s.end_ms > s.start_ms && s.end_ms <= duration,
            "Section ranges must be ordered, non-overlapping and within the song.",
        )?;
        previous_end = s.end_ms;
    }
    Ok(())
}
fn validate_breaks(breaks: &[AudioBreak], duration: u64) -> Result<()> {
    require(breaks.len() <= 100, "Break limit reached.")?;
    let mut ids = HashSet::new();
    let mut last_start = None;
    let mut cutout_end = 0;
    for b in breaks {
        require(ids.insert(b.id), "Duplicate break ID.")?;
        require(
            b.duration_ms > 0 && b.duration_ms <= 300_000 && b.song_start_ms <= duration,
            "Invalid audio break.",
        )?;
        require(
            last_start.is_none_or(|last| b.song_start_ms > last),
            "Breaks must be ordered with distinct start times.",
        )?;
        require(
            b.song_start_ms >= cutout_end,
            "Audio breaks cannot overlap cutouts.",
        )?;
        if b.kind == BreakKind::Cutout {
            let end = b
                .song_start_ms
                .checked_add(b.duration_ms)
                .ok_or_else(|| DomainError::Invalid("Time overflow".into()))?;
            require(end <= duration, "Cutout extends beyond the song.")?;
            cutout_end = end;
        }
        last_start = Some(b.song_start_ms);
    }
    Ok(())
}

#[derive(Debug, Clone, PartialEq)]
pub enum PlaybackPosition {
    Song { song_ms: u64, muted: bool },
    Insertion { break_id: Uuid, offset_ms: u64 },
    End,
}
pub fn video_to_song(video_ms: u64, duration_ms: u64, breaks: &[AudioBreak]) -> PlaybackPosition {
    let mut inserted = 0;
    for b in breaks.iter().filter(|b| b.kind == BreakKind::Insertion) {
        let start = b.song_start_ms + inserted;
        if video_ms < start {
            break;
        }
        if video_ms < start + b.duration_ms {
            return PlaybackPosition::Insertion {
                break_id: b.id,
                offset_ms: video_ms - start,
            };
        }
        inserted += b.duration_ms;
    }
    let song_ms = video_ms - inserted;
    if song_ms >= duration_ms {
        return PlaybackPosition::End;
    }
    PlaybackPosition::Song {
        song_ms,
        muted: breaks.iter().any(|b| {
            b.kind == BreakKind::Cutout
                && song_ms >= b.song_start_ms
                && song_ms < b.song_start_ms + b.duration_ms
        }),
    }
}

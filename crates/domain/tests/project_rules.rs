use mvvm_domain::*;
use uuid::Uuid;

fn step(p: Project, action: Action) -> Project {
    p.apply(p.revision, action).unwrap()
}
fn approved() -> Project {
    let mut p = Project::new("Narrative pilot".into()).unwrap();
    p = step(
        p,
        Action::SetMaster {
            asset_id: Uuid::new_v4(),
            duration_ms: 60_000,
        },
    );
    p = step(p, Action::ApproveMaster);
    p = step(
        p,
        Action::SetTreatment {
            text: "A traveller returns to an empty station.".into(),
        },
    );
    p = step(
        p,
        Action::SetSections {
            sections: vec![Section {
                id: Uuid::new_v4(),
                name: "Arrival".into(),
                start_ms: 0,
                end_ms: 60_000,
                intent: "Establish the place".into(),
            }],
        },
    );
    step(
        p,
        Action::ApproveProduction {
            local_attempts_per_shot: 3,
        },
    )
}

#[test]
fn lyric_context_is_durable_invalidates_approval_and_loses_alignment_on_master_change() {
    let original = approved();
    let mut legacy = serde_json::to_value(&original).unwrap();
    legacy.as_object_mut().unwrap().remove("lyrics");
    let restored: Project = serde_json::from_value(legacy).unwrap();
    assert!(restored.production_approved());
    let next = step(
        restored,
        Action::SetLyrics {
            lyrics: Some(LyricsContext {
                text: "User supplied wording".into(),
                source_name: "words.txt".into(),
                aligned_asset_id: Some(Uuid::new_v4()),
            }),
        },
    );
    assert!(!next.production_approved());
    let next = step(
        next,
        Action::SetMaster {
            asset_id: Uuid::new_v4(),
            duration_ms: 60_000,
        },
    );
    assert!(next.lyrics.as_ref().unwrap().aligned_asset_id.is_none());
    assert_eq!(next.lyrics.unwrap().text, "User supplied wording");
}
fn shot(p: &Project, start: u64, end: u64) -> Shot {
    Shot {
        id: Uuid::new_v4(),
        section_id: p.sections[0].id,
        start_ms: start,
        end_ms: end,
        intent: "Arrival".into(),
        pinned: false,
        candidate_asset_id: Some(Uuid::new_v4()),
        status: ShotStatus::Accepted,
        attempts: 1,
    }
}
#[test]
fn stale_writes_do_not_mutate_project() {
    let p = approved();
    let original = serde_json::to_value(&p).unwrap();
    assert_eq!(
        p.apply(
            p.revision - 1,
            Action::SetTreatment {
                text: "Lost update".into()
            }
        )
        .unwrap_err(),
        DomainError::Conflict
    );
    assert_eq!(serde_json::to_value(&p).unwrap(), original);
}
#[test]
fn changed_reference_invalidates_bound_approval() {
    let p = approved();
    assert!(p.production_approved());
    let p = step(
        p,
        Action::AddReference {
            reference: Reference {
                id: Uuid::new_v4(),
                asset_id: Uuid::new_v4(),
                name: "New face".into(),
                role: ReferenceRole::Exact,
                description: String::new(),
            },
        },
    );
    assert!(!p.production_approved());
    assert!(
        p.apply(
            p.revision,
            Action::CreateRevision {
                label: "Unauthorized".into(),
                shots: vec![]
            }
        )
        .is_err()
    );
}
#[test]
fn keep_is_explicit_and_pins_protect_against_existing_candidates() {
    let p = approved();
    let mut a = shot(&p, 0, 60_000);
    let p = step(
        p,
        Action::CreateRevision {
            label: "First".into(),
            shots: vec![a.clone()],
        },
    );
    assert!(p.active_revision_id.is_none());
    assert!(p.shots.is_empty());
    let id = p.revisions[0].id;
    let p = step(p, Action::KeepRevision { revision_id: id });
    a.intent = "Different action".into();
    let p = step(
        p,
        Action::CreateRevision {
            label: "Second".into(),
            shots: vec![a.clone()],
        },
    );
    let candidate_id = p.revisions[1].id;
    let p = step(
        p,
        Action::PinShot {
            shot_id: a.id,
            pinned: true,
        },
    );
    assert!(
        p.apply(
            p.revision,
            Action::KeepRevision {
                revision_id: candidate_id
            }
        )
        .is_err()
    );
    assert_eq!(p.active_revision_id, Some(id));
}
#[test]
fn export_range_can_pass_while_full_song_has_gap() {
    let p = approved();
    let a = shot(&p, 0, 30_000);
    let p = step(p, Action::SetShots { shots: vec![a] });
    assert!(p.validate_export_coverage(0, 30_000).is_ok());
    assert!(p.validate_export_coverage(0, 60_000).is_err());
}
#[test]
fn candidate_asset_is_not_accepted_coverage() {
    let p = approved();
    let mut a = shot(&p, 0, 60_000);
    a.status = ShotStatus::Candidate;
    let p = step(p, Action::SetShots { shots: vec![a] });
    assert!(p.validate_export_coverage(0, 60_000).is_err());
}
#[test]
fn allowance_and_overlapping_sections_are_rejected() {
    let p = approved();
    assert!(
        p.apply(
            p.revision,
            Action::ApproveProduction {
                local_attempts_per_shot: 255
            }
        )
        .is_err()
    );
    let mut a = p.sections[0].clone();
    a.id = Uuid::new_v4();
    assert!(
        p.apply(
            p.revision,
            Action::SetSections {
                sections: vec![p.sections[0].clone(), a]
            }
        )
        .is_err()
    );
}
#[test]
fn insertion_extends_video_but_cutout_advances_song() {
    let insertion = AudioBreak {
        id: Uuid::new_v4(),
        kind: BreakKind::Insertion,
        song_start_ms: 10_000,
        duration_ms: 5_000,
        asset_id: None,
    };
    let cutout = AudioBreak {
        id: Uuid::new_v4(),
        kind: BreakKind::Cutout,
        song_start_ms: 20_000,
        duration_ms: 3_000,
        asset_id: None,
    };
    let breaks = vec![insertion.clone(), cutout];
    assert_eq!(
        video_to_song(9_999, 60_000, &breaks),
        PlaybackPosition::Song {
            song_ms: 9_999,
            muted: false
        }
    );
    assert_eq!(
        video_to_song(12_000, 60_000, &breaks),
        PlaybackPosition::Insertion {
            break_id: insertion.id,
            offset_ms: 2_000
        }
    );
    assert_eq!(
        video_to_song(15_000, 60_000, &breaks),
        PlaybackPosition::Song {
            song_ms: 10_000,
            muted: false
        }
    );
    assert_eq!(
        video_to_song(25_000, 60_000, &breaks),
        PlaybackPosition::Song {
            song_ms: 20_000,
            muted: true
        }
    );
    assert_eq!(
        video_to_song(28_000, 60_000, &breaks),
        PlaybackPosition::Song {
            song_ms: 23_000,
            muted: false
        }
    );
    assert_eq!(
        video_to_song(65_000, 60_000, &breaks),
        PlaybackPosition::End
    );
}
#[test]
fn failed_action_is_atomic() {
    let p = approved();
    let before = serde_json::to_value(&p).unwrap();
    let bad = AudioBreak {
        id: Uuid::new_v4(),
        kind: BreakKind::Cutout,
        song_start_ms: 59_000,
        duration_ms: 5_000,
        asset_id: None,
    };
    assert!(
        p.apply(p.revision, Action::SetBreaks { breaks: vec![bad] })
            .is_err()
    );
    assert_eq!(before, serde_json::to_value(&p).unwrap());
}

#[test]
fn reapproval_does_not_authorize_old_direction_candidates() {
    let p = approved();
    let a = shot(&p, 0, 60_000);
    let p = step(
        p,
        Action::CreateRevision {
            label: "Old story".into(),
            shots: vec![a],
        },
    );
    let candidate_id = p.revisions[0].id;
    let p = step(
        p,
        Action::SetTreatment {
            text: "A completely different story".into(),
        },
    );
    let p = step(
        p,
        Action::ApproveProduction {
            local_attempts_per_shot: 3,
        },
    );
    assert!(
        p.apply(
            p.revision,
            Action::KeepRevision {
                revision_id: candidate_id
            }
        )
        .is_err()
    );
    assert!(
        p.apply(
            p.revision,
            Action::RestoreRevision {
                revision_id: candidate_id
            }
        )
        .is_err()
    );
}

/// A reference the owner has already opened at full size, so its approvals can go ahead.
fn reference(p: Project, role: ReferenceRole) -> (Project, Uuid) {
    let (p, id) = unreviewed_reference(p, role);
    (step(p, Action::ReviewReference { reference_id: id }), id)
}
fn unreviewed_reference(p: Project, role: ReferenceRole) -> (Project, Uuid) {
    let id = Uuid::new_v4();
    let p = step(
        p,
        Action::AddReference {
            reference: Reference {
                id,
                asset_id: Uuid::new_v4(),
                name: "Sheet".into(),
                role,
                description: String::new(),
            },
        },
    );
    (p, id)
}
fn look(sheet: Uuid, costume: &str) -> Look {
    Look {
        id: Uuid::new_v4(),
        name: costume.into(),
        hair: "Short black".into(),
        costume: costume.into(),
        sheet_reference_ids: vec![sheet],
        approved: false,
    }
}
fn traveller(looks: Vec<Look>) -> Character {
    Character {
        id: Uuid::new_v4(),
        name: "Traveller".into(),
        description: "Returns home".into(),
        looks,
    }
}
fn err(p: &Project, action: Action) -> String {
    p.apply(p.revision, action).unwrap_err().to_string()
}
fn approve_production(p: &Project) -> std::result::Result<Project, DomainError> {
    p.apply(
        p.revision,
        Action::ApproveProduction {
            local_attempts_per_shot: 3,
        },
    )
}

#[test]
fn legacy_projects_without_characters_keep_their_approval() {
    let mut legacy = serde_json::to_value(approved()).unwrap();
    let object = legacy.as_object_mut().unwrap();
    object.remove("characters");
    object.remove("lookAssignments");
    let restored: Project = serde_json::from_value(legacy).unwrap();
    assert!(restored.production_approved());
    assert!(restored.characters.is_empty());
}

#[test]
fn looks_need_exact_sheet_and_separate_approval() {
    let (p, inspiration) = reference(approved(), ReferenceRole::Inspiration);
    let (p, exact) = reference(p, ReferenceRole::Exact);
    let mut coat = look(inspiration, "Grey coat");
    coat.approved = true;
    assert!(
        err(
            &p,
            Action::SetCharacters {
                characters: vec![traveller(vec![coat.clone()])]
            }
        )
        .contains("own approval")
    );
    coat.approved = false;
    let c = traveller(vec![coat.clone()]);
    let p = step(
        p,
        Action::SetCharacters {
            characters: vec![c.clone()],
        },
    );
    assert!(err(&p, Action::ApproveLook { look_id: coat.id }).contains("exact-match"));

    coat.sheet_reference_ids = vec![exact];
    let c = Character {
        looks: vec![coat.clone()],
        ..c
    };
    let p = step(
        p,
        Action::SetCharacters {
            characters: vec![c.clone()],
        },
    );
    let p = step(p, Action::ApproveLook { look_id: coat.id });
    assert!(p.characters[0].looks[0].approved);

    // Resubmitting the unchanged approved Look keeps approval; changing its costume needs a new one.
    let characters = p.characters.clone();
    let p = step(p, Action::SetCharacters { characters });
    assert!(p.characters[0].looks[0].approved);
    let mut changed = p.characters.clone();
    changed[0].looks[0].costume = "Red coat".into();
    assert!(
        err(
            &p,
            Action::SetCharacters {
                characters: changed.clone()
            }
        )
        .contains("own approval")
    );
    changed[0].looks[0].approved = false;
    let p = step(
        p,
        Action::SetCharacters {
            characters: changed,
        },
    );
    assert!(!p.characters[0].looks[0].approved);
}

#[test]
fn production_approval_requires_approved_looks_assigned_to_every_section() {
    let (p, exact) = reference(approved(), ReferenceRole::Exact);
    let coat = look(exact, "Grey coat");
    let dress = look(exact, "Blue dress");
    let c = traveller(vec![coat.clone(), dress.clone()]);
    let p = step(
        p,
        Action::SetCharacters {
            characters: vec![c],
        },
    );
    let section = p.sections[0].id;
    assert!(
        approve_production(&p)
            .unwrap_err()
            .to_string()
            .contains("every section")
    );

    assert!(
        err(
            &p,
            Action::SetLookAssignments {
                assignments: vec![LookAssignment {
                    section_id: section,
                    look_ids: vec![coat.id, dress.id]
                }],
            }
        )
        .contains("one Look per Character")
    );
    assert!(
        err(
            &p,
            Action::SetLookAssignments {
                assignments: vec![LookAssignment {
                    section_id: Uuid::new_v4(),
                    look_ids: vec![]
                }],
            }
        )
        .contains("known section")
    );

    let p = step(
        p,
        Action::SetLookAssignments {
            assignments: vec![LookAssignment {
                section_id: section,
                look_ids: vec![coat.id],
            }],
        },
    );
    assert!(
        approve_production(&p)
            .unwrap_err()
            .to_string()
            .contains("must be approved")
    );
    let p = step(p, Action::ApproveLook { look_id: coat.id });
    let p = approve_production(&p).unwrap();
    assert!(p.production_approved());

    // An assigned Look cannot be removed out from under the plan.
    let mut removed = p.characters.clone();
    removed[0].looks.retain(|l| l.id != coat.id);
    assert!(
        err(
            &p,
            Action::SetCharacters {
                characters: removed
            }
        )
        .contains("Unassign")
    );
}

#[test]
fn changed_look_or_assignment_invalidates_production_approval() {
    let (p, exact) = reference(approved(), ReferenceRole::Exact);
    let coat = look(exact, "Grey coat");
    let dress = look(exact, "Blue dress");
    let p = step(
        p,
        Action::SetCharacters {
            characters: vec![traveller(vec![coat.clone(), dress.clone()])],
        },
    );
    let p = step(p, Action::ApproveLook { look_id: coat.id });
    let p = step(p, Action::ApproveLook { look_id: dress.id });
    let section = p.sections[0].id;
    let p = step(
        p,
        Action::SetLookAssignments {
            assignments: vec![LookAssignment {
                section_id: section,
                look_ids: vec![coat.id],
            }],
        },
    );
    let p = approve_production(&p).unwrap();

    let swapped = step(
        p.clone(),
        Action::SetLookAssignments {
            assignments: vec![LookAssignment {
                section_id: section,
                look_ids: vec![dress.id],
            }],
        },
    );
    assert!(swapped.production_approval.is_none());

    let mut renamed = p.characters.clone();
    renamed[0].looks[1].name = "Evening dress".into();
    renamed[0].looks[1].approved = false;
    let renamed = step(
        p,
        Action::SetCharacters {
            characters: renamed,
        },
    );
    assert!(renamed.production_approval.is_none());
}

#[test]
fn looks_stay_with_their_character_and_sections_drop_stale_assignments() {
    let (p, exact) = reference(approved(), ReferenceRole::Exact);
    let coat = look(exact, "Grey coat");
    let first = traveller(vec![coat.clone()]);
    let second = Character {
        id: Uuid::new_v4(),
        name: "Guard".into(),
        looks: vec![],
        ..first.clone()
    };
    let p = step(
        p,
        Action::SetCharacters {
            characters: vec![first.clone(), second.clone()],
        },
    );
    let moved = vec![
        Character {
            looks: vec![],
            ..first
        },
        Character {
            looks: vec![coat.clone()],
            ..second
        },
    ];
    assert!(err(&p, Action::SetCharacters { characters: moved }).contains("different Character"));

    let section = p.sections[0].id;
    let p = step(
        p,
        Action::SetLookAssignments {
            assignments: vec![LookAssignment {
                section_id: section,
                look_ids: vec![coat.id],
            }],
        },
    );
    let p = step(
        p,
        Action::SetSections {
            sections: vec![Section {
                id: Uuid::new_v4(),
                name: "Rewritten".into(),
                start_ms: 0,
                end_ms: 60_000,
                intent: "New structure".into(),
            }],
        },
    );
    assert!(p.look_assignments.is_empty());
}

fn place(plate: Uuid) -> Location {
    Location {
        id: Uuid::new_v4(),
        name: "Drowned pool".into(),
        description: "Flooded tiled bathhouse under cold light".into(),
        plate_reference_ids: vec![plate],
        approved: false,
    }
}

#[test]
fn legacy_projects_without_locations_keep_their_approval() {
    let mut legacy = serde_json::to_value(approved()).unwrap();
    legacy.as_object_mut().unwrap().remove("locations");
    let restored: Project = serde_json::from_value(legacy).unwrap();
    assert!(restored.production_approved());
    assert!(restored.locations.is_empty());
}

#[test]
fn locations_need_exact_plate_and_separate_approval() {
    let (p, inspiration) = reference(approved(), ReferenceRole::Inspiration);
    let (p, exact) = reference(p, ReferenceRole::Exact);
    let mut pool = place(inspiration);
    pool.approved = true;
    assert!(
        err(
            &p,
            Action::SetLocations {
                locations: vec![pool.clone()]
            }
        )
        .contains("own approval")
    );
    pool.approved = false;
    let p = step(
        p,
        Action::SetLocations {
            locations: vec![pool.clone()],
        },
    );
    assert!(
        err(
            &p,
            Action::ApproveLocation {
                location_id: pool.id
            }
        )
        .contains("exact-match")
    );

    pool.plate_reference_ids = vec![exact];
    let p = step(
        p,
        Action::SetLocations {
            locations: vec![pool.clone()],
        },
    );
    let p = step(
        p,
        Action::ApproveLocation {
            location_id: pool.id,
        },
    );
    assert!(p.locations[0].approved);

    // Resubmitting the unchanged approved Location keeps approval; changing it needs a new one.
    let locations = p.locations.clone();
    let p = step(p, Action::SetLocations { locations });
    assert!(p.locations[0].approved);
    let mut changed = p.locations[0].clone();
    changed.description = "Drained pool at dawn".into();
    assert!(
        err(
            &p,
            Action::SetLocations {
                locations: vec![changed]
            }
        )
        .contains("own approval")
    );
}

#[test]
fn unapproved_location_blocks_and_changes_invalidate_production_approval() {
    let (p, exact) = reference(approved(), ReferenceRole::Exact);
    let pool = place(exact);
    let p = step(
        p,
        Action::SetLocations {
            locations: vec![pool.clone()],
        },
    );
    assert!(!p.production_approved());
    assert!(
        approve_production(&p)
            .unwrap_err()
            .to_string()
            .contains("Location plate")
    );
    let p = step(
        p,
        Action::ApproveLocation {
            location_id: pool.id,
        },
    );
    let p = approve_production(&p).unwrap();
    assert!(p.production_approved());
    let p = step(p, Action::SetLocations { locations: vec![] });
    assert!(!p.production_approved());
}

#[test]
fn location_plate_must_use_known_distinct_references() {
    let (p, exact) = reference(approved(), ReferenceRole::Exact);
    let mut bad = place(Uuid::new_v4());
    assert!(
        err(
            &p,
            Action::SetLocations {
                locations: vec![bad.clone()]
            }
        )
        .contains("distinct project references")
    );
    bad.plate_reference_ids = vec![exact, exact];
    assert!(
        err(
            &p,
            Action::SetLocations {
                locations: vec![bad]
            }
        )
        .contains("distinct project references")
    );
    assert!(
        err(
            &p,
            Action::ApproveLocation {
                location_id: Uuid::new_v4()
            }
        )
        .contains("Unknown Location")
    );
}

#[test]
fn unused_reference_can_be_removed() {
    let (p, old) = reference(approved(), ReferenceRole::Exact);
    let (p, kept) = reference(p, ReferenceRole::Inspiration);
    let p = step(p, Action::RemoveReference { reference_id: old });
    assert_eq!(p.references.len(), 1);
    assert_eq!(p.references[0].id, kept);
    // References are part of what production approval covers.
    assert!(!p.production_approved());
    assert!(err(&p, Action::RemoveReference { reference_id: old }).contains("Unknown reference"));
}

#[test]
fn reference_in_use_cannot_be_removed() {
    let (p, sheet) = reference(approved(), ReferenceRole::Exact);
    let p = step(
        p,
        Action::SetCharacters {
            characters: vec![traveller(vec![look(sheet, "Grey coat")])],
        },
    );
    let message = err(
        &p,
        Action::RemoveReference {
            reference_id: sheet,
        },
    );
    assert!(message.contains("Traveller"), "{message}");
    assert!(message.contains("Grey coat"), "{message}");

    let (p, plate) = reference(p, ReferenceRole::Exact);
    let p = step(
        p,
        Action::SetLocations {
            locations: vec![place(plate)],
        },
    );
    let message = err(
        &p,
        Action::RemoveReference {
            reference_id: plate,
        },
    );
    assert!(message.contains("Drowned pool"), "{message}");
}

fn board(section_id: Uuid, frames: usize) -> Storyboard {
    Storyboard {
        section_id,
        columns: 3,
        frames: (0..frames)
            .map(|i| StoryboardFrame {
                id: Uuid::new_v4(),
                asset_id: Uuid::new_v4(),
                caption: format!("Frame {}", i + 1),
                comment: String::new(),
            })
            .collect(),
        approved: false,
    }
}
fn set_board(p: Project, b: Storyboard) -> Project {
    step(p, Action::SetStoryboard { storyboard: b })
}
fn board_err(p: &Project, b: Storyboard) -> String {
    err(p, Action::SetStoryboard { storyboard: b })
}

#[test]
fn legacy_projects_without_storyboards_keep_their_approval() {
    let mut legacy = serde_json::to_value(approved()).unwrap();
    legacy.as_object_mut().unwrap().remove("storyboards");
    let restored: Project = serde_json::from_value(legacy).unwrap();
    assert!(restored.production_approved());
    assert!(restored.storyboards.is_empty());
}

#[test]
fn storyboard_layout_and_frame_limits() {
    let p = approved();
    let section = p.sections[0].id;
    assert!(board_err(&p, board(Uuid::new_v4(), 9)).contains("Unknown section"));
    assert!(board_err(&p, board(section, 17)).contains("at most 16"));
    let mut wide = board(section, 9);
    wide.columns = 5;
    assert!(board_err(&p, wide).contains("2 to 4 columns"));
    let mut twin = board(section, 2);
    twin.frames[1].id = twin.frames[0].id;
    assert!(board_err(&p, twin).contains("Duplicate"));
}

#[test]
fn storyboard_lock_is_its_own_approval() {
    let p = approved();
    let section = p.sections[0].id;
    let mut b = board(section, 9);
    b.approved = true;
    assert!(board_err(&p, b.clone()).contains("own approval"));

    let p = set_board(p, board(section, 0));
    let lock = Action::ApproveStoryboard {
        section_id: section,
    };
    assert!(err(&p, lock.clone()).contains("Add frames"));
    b.approved = false;
    let p = set_board(p, b);
    assert_eq!(
        p.storyboards.len(),
        1,
        "setting a section's board replaces it"
    );
    let p = step(p, lock);
    assert!(p.storyboards[0].approved);

    // Resubmitting the unchanged locked board keeps the lock; any edit, even a comment, unlocks it.
    let same = p.storyboards[0].clone();
    let p = set_board(p, same.clone());
    assert!(p.storyboards[0].approved);
    let mut edited = same;
    edited.frames[0].comment = "Make her laugh here".into();
    edited.approved = false;
    let p = set_board(p, edited);
    assert!(!p.storyboards[0].approved);
    assert_eq!(p.storyboards[0].frames[0].comment, "Make her laugh here");
}

#[test]
fn production_waits_for_every_section_board_once_storyboarding_starts() {
    let p = approved();
    let section = p.sections[0].id;
    let p = set_board(p, board(section, 9));
    assert!(!p.production_approved());
    assert!(
        approve_production(&p)
            .unwrap_err()
            .to_string()
            .contains("storyboard")
    );
    let p = step(
        p,
        Action::ApproveStoryboard {
            section_id: section,
        },
    );
    assert!(approve_production(&p).is_ok());
}

fn cut_plan(edges: &[u64]) -> CutPlan {
    CutPlan {
        density_percent: 45,
        slots: edges
            .windows(2)
            .map(|w| CutSlot {
                start_ms: w[0],
                end_ms: w[1],
            })
            .collect(),
    }
}

#[test]
fn cut_plan_must_cover_the_song_in_order() {
    let p = approved();
    let set = |plan: CutPlan| Action::SetCutPlan { cut_plan: plan };
    assert!(err(&p, set(cut_plan(&[0, 30_000]))).contains("whole song"));
    assert!(err(&p, set(cut_plan(&[0, 100, 60_000]))).contains("at least 200 ms"));
    let mut gap = cut_plan(&[0, 30_000, 60_000]);
    gap.slots[1].start_ms = 31_000;
    assert!(err(&p, set(gap)).contains("whole song"));
    let mut wild = cut_plan(&[0, 60_000]);
    wild.density_percent = 5;
    assert!(err(&p, set(wild)).contains("density"));

    let p = step(p, set(cut_plan(&[0, 2_000, 4_000, 60_000])));
    assert_eq!(p.cut_plan.as_ref().unwrap().slots.len(), 3);
    // Cut timing is part of what production approval covers.
    assert!(!p.production_approved());
}

#[test]
fn legacy_projects_without_cut_plan_keep_their_approval() {
    let mut legacy = serde_json::to_value(approved()).unwrap();
    legacy.as_object_mut().unwrap().remove("cutPlan");
    let restored: Project = serde_json::from_value(legacy).unwrap();
    assert!(restored.production_approved());
    assert!(restored.cut_plan.is_none());
}

#[test]
fn approval_waits_until_each_sheet_and_plate_was_opened_at_full_size() {
    let (p, sheet) = unreviewed_reference(approved(), ReferenceRole::Exact);
    let (p, plate) = unreviewed_reference(p, ReferenceRole::Exact);
    let coat = look(sheet, "Grey coat");
    let pool = place(plate);
    let p = step(
        p,
        Action::SetCharacters {
            characters: vec![traveller(vec![coat.clone()])],
        },
    );
    let p = step(
        p,
        Action::SetLocations {
            locations: vec![pool.clone()],
        },
    );
    assert!(err(&p, Action::ApproveLook { look_id: coat.id }).contains("full size"));
    assert!(
        err(
            &p,
            Action::ApproveLocation {
                location_id: pool.id
            }
        )
        .contains("full size")
    );

    let p = step(
        p,
        Action::ReviewReference {
            reference_id: sheet,
        },
    );
    let p = step(
        p,
        Action::ReviewReference {
            reference_id: plate,
        },
    );
    // Reviewing twice is harmless and keeps one record.
    let p = step(
        p,
        Action::ReviewReference {
            reference_id: plate,
        },
    );
    assert_eq!(p.reviewed_reference_ids.len(), 2);
    let p = step(p, Action::ApproveLook { look_id: coat.id });
    let p = step(
        p,
        Action::ApproveLocation {
            location_id: pool.id,
        },
    );
    assert!(p.characters[0].looks[0].approved && p.locations[0].approved);
    assert!(
        err(
            &p,
            Action::ReviewReference {
                reference_id: Uuid::new_v4()
            }
        )
        .contains("Unknown reference")
    );
}

#[test]
fn reviewing_a_reference_keeps_production_approval_and_legacy_projects_load() {
    let (p, keyframe) = unreviewed_reference(approved(), ReferenceRole::Exact);
    let p = approve_production(&p).unwrap();
    let p = step(
        p,
        Action::ReviewReference {
            reference_id: keyframe,
        },
    );
    assert!(p.production_approved());

    let mut legacy = serde_json::to_value(&p).unwrap();
    legacy
        .as_object_mut()
        .unwrap()
        .remove("reviewedReferenceIds");
    let restored: Project = serde_json::from_value(legacy).unwrap();
    assert!(restored.reviewed_reference_ids.is_empty());
    assert!(restored.production_approved());

    // A removed reference leaves no review record behind.
    let p = step(
        p,
        Action::RemoveReference {
            reference_id: keyframe,
        },
    );
    assert!(p.reviewed_reference_ids.is_empty());
}

fn two_sections(p: Project) -> (Project, Section, Section) {
    let first = Section {
        id: Uuid::new_v4(),
        name: "Cold open".into(),
        start_ms: 0,
        end_ms: 12_000,
        intent: "On the run".into(),
    };
    let second = Section {
        id: Uuid::new_v4(),
        name: "Chorus".into(),
        start_ms: 12_000,
        end_ms: 60_000,
        intent: "The run".into(),
    };
    let p = step(
        p,
        Action::SetSections {
            sections: vec![first.clone(), second.clone()],
        },
    );
    (p, first, second)
}

#[test]
fn section_change_that_deletes_a_locked_storyboard_is_refused() {
    let (p, first, second) = two_sections(approved());
    let p = set_board(p, board(first.id, 9));
    let p = step(
        p,
        Action::ApproveStoryboard {
            section_id: first.id,
        },
    );
    let p = set_board(p, board(second.id, 4));

    // Dropping "Cold open" would delete its locked board: refused, naming the section and its time.
    let merged = Section {
        start_ms: 0,
        ..second.clone()
    };
    let message = err(
        &p,
        Action::SetSections {
            sections: vec![merged],
        },
    );
    assert!(message.contains("Cold open"), "{message}");
    assert!(message.contains("0:00–0:12"), "{message}");
    assert!(message.contains("Unlock"), "{message}");
    assert_eq!(p.storyboards.len(), 2, "nothing changed");

    // Retiming a section keeps its id and its locked board.
    let retimed = step(
        p.clone(),
        Action::SetSections {
            sections: vec![
                Section {
                    end_ms: 10_000,
                    ..first.clone()
                },
                Section {
                    start_ms: 10_000,
                    ..second.clone()
                },
            ],
        },
    );
    assert!(retimed.storyboards.iter().any(|b| b.approved));

    // An unlocked draft board can go with its section.
    let dropped = step(
        p,
        Action::SetSections {
            sections: vec![Section {
                end_ms: 60_000,
                ..first
            }],
        },
    );
    assert_eq!(dropped.storyboards.len(), 1);
    assert_eq!(dropped.storyboards[0].section_id, dropped.sections[0].id);
}

#[test]
fn logline_is_saved_short_and_part_of_the_approved_story() {
    let p = approved();
    assert!(p.logline.is_empty());
    let mut legacy = serde_json::to_value(&p).unwrap();
    legacy.as_object_mut().unwrap().remove("logline");
    let restored: Project = serde_json::from_value(legacy).unwrap();
    assert!(
        restored.production_approved(),
        "old projects keep their approval"
    );

    let written = step(
        p.clone(),
        Action::SetLogline {
            text: "Two lovers run from both houses.".into(),
        },
    );
    assert_eq!(written.logline, "Two lovers run from both houses.");
    assert!(
        !written.production_approved(),
        "a new logline changes the story, so production approval is cleared like a treatment edit"
    );
    assert_eq!(
        err(
            &p,
            Action::SetLogline {
                text: "x".repeat(201)
            }
        ),
        "Keep the logline to one sentence (200 characters)."
    );
}

#[test]
fn lyric_fixes_are_saved_per_line_and_never_touch_approval() {
    let p = approved();
    let vocal = Uuid::new_v4();
    let fixed = step(
        p.clone(),
        Action::SetLyricLine {
            asset_id: vocal,
            start_ms: 77_700,
            text: "The walls close in, they won't cave in.".into(),
        },
    );
    assert_eq!(fixed.lyric_edits.len(), 1);
    assert_eq!(
        fixed.lyric_edits[0].text,
        "The walls close in, they won't cave in."
    );
    assert!(
        fixed.production_approved(),
        "fixing a misheard word is not a story change"
    );

    let again = step(
        fixed,
        Action::SetLyricLine {
            asset_id: vocal,
            start_ms: 77_700,
            text: "The walls close in.".into(),
        },
    );
    assert_eq!(again.lyric_edits.len(), 1, "a line has one fix, the latest");
    let cleared = step(
        again,
        Action::SetLyricLine {
            asset_id: vocal,
            start_ms: 77_700,
            text: "  ".into(),
        },
    );
    assert!(
        cleared.lyric_edits.is_empty(),
        "an empty fix goes back to what was heard"
    );

    assert_eq!(
        err(
            &p,
            Action::SetLyricLine {
                asset_id: vocal,
                start_ms: 0,
                text: "x".repeat(501)
            }
        ),
        "A lyric line can be at most 500 characters."
    );

    let mut legacy = serde_json::to_value(&p).unwrap();
    legacy.as_object_mut().unwrap().remove("lyricEdits");
    let restored: Project = serde_json::from_value(legacy).unwrap();
    assert!(restored.lyric_edits.is_empty() && restored.production_approved());
}

#[test]
fn each_transcript_cue_is_crossed_out_on_its_own() {
    let p = approved();
    let vocal = Uuid::new_v4();
    let cross = |p: Project, cue: TranscriptCue, crossed: bool| {
        step(
            p,
            Action::CrossOutCue {
                asset_id: vocal,
                cue,
                crossed,
            },
        )
    };
    let p = cross(p, TranscriptCue::Summary, true);
    let p = cross(p, TranscriptCue::Summary, true);
    let p = cross(p, TranscriptCue::Topics, true);
    assert_eq!(p.crossed_cues.len(), 2, "crossing twice keeps one mark");
    assert!(
        p.is_crossed(vocal, TranscriptCue::Summary) && p.is_crossed(vocal, TranscriptCue::Topics)
    );
    assert!(
        !p.is_crossed(vocal, TranscriptCue::Intent)
            && !p.is_crossed(vocal, TranscriptCue::Sentiment)
    );
    assert!(
        !p.is_crossed(Uuid::new_v4(), TranscriptCue::Summary),
        "marks belong to one audio file"
    );
    let p = cross(p, TranscriptCue::Topics, false);
    assert!(
        p.is_crossed(vocal, TranscriptCue::Summary) && !p.is_crossed(vocal, TranscriptCue::Topics)
    );
    assert!(
        p.production_approved(),
        "crossing out a cue is not a story change"
    );
}

#[test]
fn changing_the_song_never_deletes_locked_storyboards() {
    let (p, first, _second) = two_sections(approved());
    let p = set_board(p, board(first.id, 9));
    let p = step(
        p,
        Action::ApproveStoryboard {
            section_id: first.id,
        },
    );
    let master = p.master.clone().unwrap();

    // Picking the song that is already the master changes nothing.
    let same = step(
        p.clone(),
        Action::SetMaster {
            asset_id: master.asset_id,
            duration_ms: master.duration_ms,
        },
    );
    assert_eq!(same.sections.len(), p.sections.len());
    assert_eq!(same.storyboards.len(), p.storyboards.len());
    assert_eq!(same.master.as_ref().unwrap().approved, master.approved);

    // A different song would clear the sections and boards: refused while a board is locked.
    let message = err(
        &p,
        Action::SetMaster {
            asset_id: Uuid::new_v4(),
            duration_ms: 134_000,
        },
    );
    assert!(message.contains("Cold open"), "{message}");
    assert!(message.contains("Unlock"), "{message}");
}

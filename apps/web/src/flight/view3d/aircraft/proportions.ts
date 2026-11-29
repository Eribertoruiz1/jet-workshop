/**
 * The dressing of the aircraft: the one table of its proportions (brief 008).
 *
 * The flight model computes a body of revolution and a wing. Everything in
 * this table is drawing: it has no weight, no drag and no lift. Each size is
 * a multiple of the body's diameter (D) or of its length (L), so the dressed
 * aircraft keeps its shape at every wing size. Stations are distances aft of
 * the nose tip.
 *
 * Reference class, for proportions only: the supersonic fighter prototypes
 * of 1953 to 1958, slender and in bare metal. It is not a replica of any of
 * them, and the registration is invented.
 */

export const DRESSING = {
  /** Height of the body axis above the ground with the aircraft level on its wheels, in D. Set by the tail clearing the runway at the model's rotation limit of 15 deg. */
  axisHeight_D: 1.55,

  probe: {
    /** Length ahead of the nose tip, in L */
    length_L: 0.085,
    tipRadius_D: 0.012,
    baseRadius_D: 0.032,
  },

  canopy: {
    start_L: 0.185,
    end_L: 0.37,
    /** Greatest half width, in D */
    halfWidth_D: 0.31,
    /** Greatest height above the top of the body, in D */
    height_D: 0.4,
    /** Fractions of the canopy's length: end of the windscreen, the two frames, start of the metal fairing behind the glass */
    windscreenEnd: 0.3,
    bowAt: 0.63,
    fairingFrom: 0.8,
    frameWidth: 0.035,
    /** Width of the sill frame, as a fraction of the arc of each section */
    sill: 0.09,
    /** Fractions of its length where it is tallest and where it is widest */
    tallestAt: 0.36,
    widestAt: 0.4,
    /** The frame stands this proud of the glass, and the dark floor this far above the body, in D */
    frameProud_D: 0.006,
    floorLift_D: 0.008,
    /** The seat: where along the canopy, and its length, height and width in D */
    seat: { at: 0.6, length_D: 0.2, height_D: 0.24, width_D: 0.26 },
    /** The pilot: where along the canopy; helmet radius and height above the body; shoulders' length, height and width, in D */
    pilot: { at: 0.47, helmetRadius_D: 0.115, helmetHeight_D: 0.2, shouldersLength_D: 0.2, shouldersHeight_D: 0.14, shouldersWidth_D: 0.4 },
  },

  intake: {
    lip_L: 0.335,
    end_L: 0.8,
    /** Centre of the duct's section, from the body axis, in D */
    centre_D: 0.31,
    /** Greatest half width of the duct's section, in D: with the centre, it stands 0.21 D proud of the body */
    halfWidth_D: 0.4,
    /** Half width at the aft end, in D: there the duct has sunk into the body */
    endHalfWidth_D: 0.15,
    halfHeight_D: 0.36,
    /** The half cone in the mouth */
    coneAhead_L: 0.032,
    coneBehind_L: 0.03,
    coneRadius_D: 0.22,
    coneCentre_D: 0.46,
    /** The mouth is drawn dark this far behind the lip, in L, at this fraction of the lip's size */
    mouthDepth_L: 0.012,
    mouthScale: 0.92,
  },

  nozzle: {
    /** Starts this far ahead of the end of the body and ends this far behind it, in L */
    overlap_L: 0.02,
    length_L: 0.05,
    exitRadius_D: 0.4,
    /** Radii as fractions of the body's: where it sleeves the body, at its waist, and the inner lip as a fraction of the exit */
    sleeve: 1.006,
    waist: 0.94,
    lip: 0.97,
    /** Dark inside, up to this depth ahead of the exit, in L: it stops just behind the body's flat base, which would show otherwise */
    depth_L: 0.046,
    insideRadius_D: 0.36,
  },

  fin: {
    rootStart_L: 0.7,
    rootChord_L: 0.26,
    tipChord_L: 0.085,
    /** Height above its root, in D */
    height_D: 1.85,
    /** The root is sunk into the body: its height above the axis, in D */
    root_D: 0.42,
    sweepDeg: 52,
    thickness: 0.05,
    /** The orange band, as fractions of the fin's height */
    band: [0.64, 0.8] as const,
    /** The registration sits below the band, centred at this fraction of the height and of the chord */
    registrationAt: [0.36, 0.52] as const,
  },

  stabilizer: {
    /** Height on the fin, as a fraction of the fin's height */
    atFinHeight: 0.42,
    rootStart_L: 0.84,
    rootChord_L: 0.115,
    tipChord_L: 0.045,
    semiSpan_D: 1.75,
    sweepDeg: 45,
    thickness: 0.05,
  },

  gear: {
    noseStation_L: 0.21,
    /** The model's point: the main wheels touch the runway here */
    mainStation_L: 0.7,
    /** Half the track of the main wheels, in D */
    mainHalfTrack_D: 1.39,
    /** The wheel sits this far outboard of its leg, in D */
    mainWheelOffset_D: 0.14,
    mainWheelRadius_D: 0.3,
    mainWheelWidth_D: 0.19,
    noseWheelRadius_D: 0.21,
    noseWheelWidth_D: 0.13,
    strutRadius_D: 0.04,
    /** Wheels, as fractions of the wheel's radius: the hub, the tyre's shoulder and its crown's edge */
    hub: 0.55,
    shoulder: 0.82,
    crownEdge: 0.94,
    /** The nose wheel's fork, in D: gap beside the tyre, plate thickness and depth, bridge height, axle radius */
    fork: { gap_D: 0.03, plate_D: 0.02, depth_D: 0.05, bridge_D: 0.03, axleRadius_D: 0.015 },
    pistonRadius_D: 0.027,
    /** The nose leg's hinge, below the axis, in D */
    noseHinge_D: 0.38,
    /** Angles the legs turn through to stow, degrees: the main legs inwards, the nose leg aft */
    mainStowDeg: 90,
    noseStowDeg: 97,
    /** The gear is fully down below the first height and fully up above the second, in m. Drawing: the model has no gear. */
    downBelow_m: 12,
    upAbove_m: 45,
  },

  lights: {
    radius_D: 0.035,
    /** Chord fraction of the tip where the lens sits */
    atChord: 0.3,
  },

  wingTip: {
    /** The orange tips, as a fraction of the half span */
    band: 0.07,
  },

  antiglare: {
    /** The matte panel ahead of the canopy: from this station to the windscreen, this far to each side of the top */
    start_L: 0.035,
    halfAngleDeg: 34,
  },
} as const;

/** The registration painted on the fin. Invented: it belongs to no aircraft. */
export const REGISTRATION = "JW-52";

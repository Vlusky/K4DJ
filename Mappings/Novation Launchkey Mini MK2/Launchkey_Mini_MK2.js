/**
 * K4DJ - Launchkey Mini MK2 Edition
 * v1.0.0
 *
 * K4DJ (Keys for DJ) is a (soon to be collection of) mapping(s) for Mixxx that turns your midi keyboard
 * into a comprehensive DJ Controller. It also reuses the keybed for Absolute Transposition and Tone Play/
 * Keyboard Mode.
 *
 * Features of the Launchkey Mini MK2 Edition
 * - 6 Pad Pages (with page 2 to 5 mirroring the DDJ 400)
 * - 4 Knob Modes covering mixer and master functions
 * - Full control over two of Mixxx's Effect Units
 * - Color coded pads
 * - Library navigation
 *
 * For more details, visit <REPO_LINK>
 *
 * Copyright (C) 2026 vlsk graphics, <EMAIL_HERE>
 *
 * MIT License
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy of this software
 * and associated documentation files (the “Software”), to deal in the Software without restriction,
 * including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense,
 * and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so,
 * subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all copies or substantial
 * portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED “AS IS”, WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT
 * LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT.
 * IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
 * WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE
 * SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
 *
 */

var LaunchkeyMini = {
    // Current Active Layers
    currentPadPage: 0,   // 0 to 5 (Pages 1 to 6)
    currentKnobMode: 0,  // 0 to 3 (Modes 1 to 4)

    // Temporary active for visual feedback
    padMoments: new Array(16).fill(false),

    // Overlay Settings & Flags
    isOverlayActive: false,
    timerId: null,
    overlayPadInteracted: false,

    // Page Change
    topCircleHeld: false,
    bottomCircleHeld: false,
    topCircleExecutedTap: false,
    bottomCircleExecutedTap: false,

    LONG_PRESS_THRESHOLD: 200,
    SINGLE_PRESS_DELAY: 400,

    // Hotcue Logic
    hotcueHoldPad: -1,
    hotcuePendingPad: -1,
    deleteStandby: false,
    hotcueDeleteTimer: null,
    hotcueVerifyDeleteTimer: null,
    hotcueDeletedPads: new Array(16).fill(false),

    HOTCUE_HOLD_DELAY: 200,

    // Change FX Logic
    fxHoldPad: -1,
    fxStandbyPads: {},
    fxfxScrollTimers: {},

    // Page/Mode change time tracking
    topCirclePressedTime: 0,
    bottomCirclePressedTime: 0,

    // Transport Controls
    syncTimerIdCh1: null, // Hold for Sync Lock. Apparently we need to do this manually
    syncTimerIdCh2: null,

    isSetLoopEndCh1: false, // Will toggle
    isSetLoopEndCh2: false,

    isExitingLoopCh1: false,
    isExitingLoopCh2: false,

    // For soft takeover
    lastKnobTargets: [],

    // Keyboard mode
    savedKeyCh1: null,
    savedKeyCh2: null,
    keysHeldCh1: new Array(12).fill(0),
    keysHeldCh2: new Array(12).fill(0),
    activeNoteIndexCh1: -1,
    activeNoteIndexCh2: -1,

    // The delayed hold repeat
    REPEAT_DELAY: 400,
    REPEAT_INTERVAL: 100,
    repeatTimers: null
};

var MIDI = {
    // Navigation (MIDI CC)
    SCENE_UP:    0x68,
    SCENE_DOWN:  0x69,
    TRACK_LEFT:  0x6A,
    TRACK_RIGHT: 0x6B,

    // Circle buttons (MIDI Note)
    CIRCLE_TOP:    0x68,
    CIRCLE_BOTTOM: 0x78,

    // Pad rows
    PAD_TOP_START:    0x60,
    PAD_TOP_END:      0x67,
    PAD_BOTTOM_START: 0x70,
    PAD_BOTTOM_END:   0x77,

    // Also MIDI CC
    POT_START: 0x15,

    // The keybed
    KEYS_TRANSPOSE_CH1_OCTAVE: 3,
    KEYS_TRANSPOSE_CH2_OCTAVE: 4,
    KEYS_MOMENT_CH1_OCTAVE:    5,
    KEYS_MOMENT_CH2_OCTAVE:    6,

    // Bitwise be damned
    NOTE_ON:  0x90,
    NOTE_OFF: 0x80,
    CC:       0xB0
};

MIDI.KEYS_TRANSPOSE_CH1_START = (MIDI.KEYS_TRANSPOSE_CH1_OCTAVE + 1) * 12;
MIDI.KEYS_TRANSPOSE_CH2_START = (MIDI.KEYS_TRANSPOSE_CH2_OCTAVE + 1) * 12;
MIDI.KEYS_MOMENT_CH1_START    = (MIDI.KEYS_MOMENT_CH1_OCTAVE + 1) * 12;
MIDI.KEYS_MOMENT_CH2_START    = (MIDI.KEYS_MOMENT_CH2_OCTAVE + 1) * 12;

/**
 * Initialization: Triggered automatically when Mixxx connects to the InControl port
 */
LaunchkeyMini.init = function(id, debugging) {
    print("Launchkey Mini MK2: Initializing InControl mapping infrastructure...");

    // Send Extended Mode ON Handshake to the hardware (Channel 1, Note 0x0C, Val 0x7F)
    midi.sendShortMsg(MIDI.NOTE_ON, 0x0C, 0x7F);

    // Flash everything clear and render our initial performance page state
    LaunchkeyMini.clearAllPads();
    LaunchkeyMini.renderCurrentPage();

    // LED Re-render callbacks
    var decks = ["[Channel1]", "[Channel2]"];
    for (var d = 0; d < decks.length; d++) {
        var ch = decks[d];
        engine.makeConnection(ch, "play", LaunchkeyMini.onEngineStateChange);
        engine.makeConnection(ch, "cue_indicator", LaunchkeyMini.onEngineStateChange);
        engine.makeConnection(ch, "sync_enabled", LaunchkeyMini.onEngineStateChange);
        engine.makeConnection(ch, "loop_enabled", LaunchkeyMini.onEngineStateChange);
        engine.makeConnection(ch, "pfl", LaunchkeyMini.onEngineStateChange);
        engine.makeConnection(ch, "track_loaded", LaunchkeyMini.onEngineStateChange);
        engine.makeConnection(ch, "eject", LaunchkeyMini.onEngineStateChange);

        for (var h = 1; h <= 8; h++) {
            engine.makeConnection(ch, "hotcue_" + h + "_enabled", LaunchkeyMini.onEngineStateChange);
        }

        var loopSizesToConnect = ["0.25", "0.5", "1", "2", "4", "8", "16", "32"];
        for (var i = 0; i < loopSizesToConnect.length; i++) {
            engine.makeConnection(ch, "beatloop_" + loopSizesToConnect[i] + "_enabled", LaunchkeyMini.onEngineStateChange);
        }
    }

    for (var s = 1; s <= 16; s++) {
        engine.makeConnection("[Sampler" + s + "]", "track_loaded", LaunchkeyMini.onEngineStateChange);
    }

    var units = ["EffectUnit1", "EffectUnit2"];
    for (var u = 0; u < units.length; u++) {
        var unitStr = units[u];

        engine.makeConnection("[EffectRack1_" + unitStr + "_Effect1]", "enabled", LaunchkeyMini.onEngineStateChange);
        engine.makeConnection("[EffectRack1_" + unitStr + "_Effect2]", "enabled", LaunchkeyMini.onEngineStateChange);
        engine.makeConnection("[EffectRack1_" + unitStr + "_Effect3]", "enabled", LaunchkeyMini.onEngineStateChange);

        engine.makeConnection("[EffectRack1_" + unitStr + "]", "group_[Channel1]_enable", LaunchkeyMini.onEngineStateChange);
        engine.makeConnection("[EffectRack1_" + unitStr + "]", "group_[Channel2]_enable", LaunchkeyMini.onEngineStateChange);
    }

    // Soft Takeover initialization
    for (var d = 0; d < decks.length; d++) {
        var ch = decks[d];
        var eq = "[EqualizerRack1_" + ch + "_Effect1]";

        engine.softTakeover(eq, "parameter1", true);
        engine.softTakeover(eq, "parameter2", true);
        engine.softTakeover(eq, "parameter3", true);
        engine.softTakeover(ch, "volume", true);
        engine.softTakeover(ch, "pregain", true);
        engine.softTakeover(ch, "rate", true)
        engine.softTakeover("[QuickEffectRack1_" + ch + "]", "super1", true);

        for (var f = 1; f <= 3; f++) {
            engine.softTakeover("[EffectRack1_EffectUnit" + (d+1) + "_Effect" + f + "]", "meta", true);
        }
        engine.softTakeover("[EffectRack1_EffectUnit" + (d+1) + "]", "mix", true);
    }

    engine.softTakeover("[Master]", "gain", true);
    engine.softTakeover("[Master]", "balance", true);
    engine.softTakeover("[Master]", "headGain", true);
    engine.softTakeover("[Master]", "headMix", true);

    // Initialize tracking array for the 8 physical pots
    for (var i = 0; i < 8; i++) {
        LaunchkeyMini.lastKnobTargets[i] = { group: "", key: "" };
    }

    LaunchkeyMini.renderPageOneTransport();
    print("Launchkey Mini MK2: Initialization complete. Extended Mode Active.");
};

/**
 * Shutdown: Triggered when closing Mixxx or disabling the controller profile
 */
LaunchkeyMini.shutdown = function() {
    print("Launchkey Mini MK2: Cleaning up and exiting Extended Mode...");

    if (LaunchkeyMini.timerId) {
        engine.stopTimer(LaunchkeyMini.timerId);
        LaunchkeyMini.timerId = null;
    }

    LaunchkeyMini.clearAllPads();

    midi.sendShortMsg(MIDI.NOTE_ON, 0x0C, 0x00);
};

/* =========================================================================
 * UTILITY & TRANSLATORS
 * ========================================================================= */

/**
 * Converts a physical layout note number to a sequential index (0 - 15)
 */
LaunchkeyMini.getPadIndex = function(note) {
    if (note >= MIDI.PAD_TOP_START && note <= MIDI.PAD_TOP_END) {
        return note - MIDI.PAD_TOP_START;      // Top Row: Pads 0 - 7
    } else if (note >= MIDI.PAD_BOTTOM_START && note <= MIDI.PAD_BOTTOM_END) {
        return (note - MIDI.PAD_BOTTOM_START) + 8; // Bottom Row: Pads 8 - 15
    }
    return -1;
};

/**
 * Converts a sequential index (0 - 15) back to its physical hardware note number
 */
LaunchkeyMini.getPadNote = function(index) {
    if (index >= 0 && index <= 7) {
        return MIDI.PAD_TOP_START + index;
    } else if (index >= 8 && index <= 15) {
        return MIDI.PAD_BOTTOM_START + (index - 8);
    }
    return -1;
};

/**
 * Computes Novation velocity color bytes: Red (0-3) + Green (0-3) * 16
 */
LaunchkeyMini.makeColor = function(red, green) {
    if (red === 0 && green === 0) return 0;
    return red + (green * 16);
};

/**
 * Standard utility to hard-clear all velocity outputs across the pad grid
 */
LaunchkeyMini.clearAllPads = function() {
    for (var i = 0; i < 16; i++) {
        var note = LaunchkeyMini.getPadNote(i);
        if (note !== -1) {
            midi.sendShortMsg(MIDI.NOTE_ON, note, 0);
        }
    }
};

/**
 * Handles keyboard-style hold-to-repeat actions for buttons.
 * Defensively initializes its own state container to prevent type errors.
 */
LaunchkeyMini.handleHoldToRepeat = function(timerKey, isNoteOn, actionFunc) {
    // Javascript.
    if (!LaunchkeyMini.repeatTimers) {
        LaunchkeyMini.repeatTimers = {};
    }

    if (isNoteOn) {
        actionFunc();

        // Clean up any remaining timers
        if (LaunchkeyMini.repeatTimers[timerKey]) {
            engine.stopTimer(LaunchkeyMini.repeatTimers[timerKey]);
            LaunchkeyMini.repeatTimers[timerKey] = null;
        }

        // Wait a bit...
        LaunchkeyMini.repeatTimers[timerKey] = engine.beginTimer(LaunchkeyMini.REPEAT_DELAY, function() {
            // ...and THEN repeat
            LaunchkeyMini.repeatTimers[timerKey] = engine.beginTimer(LaunchkeyMini.REPEAT_INTERVAL, function() {
                actionFunc();
            }, false);

        }, true);
    }
    else {
        // Check if the key exists and kill its timer
        if (LaunchkeyMini.repeatTimers[timerKey]) {
            engine.stopTimer(LaunchkeyMini.repeatTimers[timerKey]);
            LaunchkeyMini.repeatTimers[timerKey] = null;
        }
    }
};

/* =========================================================================
 * VISUAL OVERLAY ENGINE
 * ========================================================================= */

/**
 * Constructs the dual-axis layer visual menu across the 16 pads
 */
LaunchkeyMini.renderOverlay = function() {
    var colorPadPageBG  = LaunchkeyMini.makeColor(1, 0);
    var colorKnobModeBG = LaunchkeyMini.makeColor(0, 1);
    var colorActive     = LaunchkeyMini.makeColor(3, 3);

    for (var i = 0; i < 16; i++) {
        var note = LaunchkeyMini.getPadNote(i);
        if (note === -1) continue;

        var padPageGroup = -1;
        if (i === 0 || i === 8)  padPageGroup = 0;
        if (i === 1 || i === 9)  padPageGroup = 1;
        if (i === 2 || i === 10) padPageGroup = 2;
        if (i === 3 || i === 11) padPageGroup = 3;
        if (i === 4 || i === 12) padPageGroup = 4;
        if (i === 5 || i === 13) padPageGroup = 5;

        if (padPageGroup !== -1) {
            var pColor = (padPageGroup === LaunchkeyMini.currentPadPage) ? colorActive : colorPadPageBG;
            midi.sendShortMsg(MIDI.NOTE_ON, note, pColor);
            continue;
        }

        var knobModeGroup = -1;
        if (i === 6)  knobModeGroup = 0;
        if (i === 7)  knobModeGroup = 1;
        if (i === 14) knobModeGroup = 2;
        if (i === 15) knobModeGroup = 3;

        if (knobModeGroup !== -1) {
            var kColor = (knobModeGroup === LaunchkeyMini.currentKnobMode) ? colorActive : colorKnobModeBG;
            midi.sendShortMsg(MIDI.NOTE_ON, note, kColor);
        }
    }

    LaunchkeyMini.updatePageIndicator()
};

/**
 * Callback system linked directly to the Mixxx non-blocking execution thread
 */
LaunchkeyMini.timeoutOverlay = function() {
    LaunchkeyMini.isOverlayActive = false;
    LaunchkeyMini.timerId = null;
    print("Launchkey Mini: Overlay timed out. Returning to performance view.");
    LaunchkeyMini.renderCurrentPage();
};

/* =========================================================================
 * HARDWARE CONTROL EVENT HANDLERS
 * ========================================================================= */

/**
 * Intercepts Circle Menu inputs to determine Tap vs Hold states
 *
 * Top Circle    : Change Knob Mode
 * Bottom Circle : Change Pad Page
 */
LaunchkeyMini.handlePageButton = function(channel, control, value, status, group) {
    var currentTime = new Date().getTime();
    var isTopCircle = (control === MIDI.CIRCLE_TOP);

    if (value > 0) {
        // --- BUTTON DOWN ---
        if (LaunchkeyMini.timerId) {
            engine.stopTimer(LaunchkeyMini.timerId);
            LaunchkeyMini.timerId = null;
        }

        LaunchkeyMini.isOverlayActive = true;
        LaunchkeyMini.overlayPadInteracted = false;

        if (isTopCircle) {
            LaunchkeyMini.topCircleHeld = true;
            LaunchkeyMini.topCirclePressedTime = currentTime;
        } else {
            LaunchkeyMini.bottomCircleHeld = true;
            LaunchkeyMini.bottomCirclePressedTime = currentTime;
        }

        LaunchkeyMini.renderOverlay();
    } else {
        // --- BUTTON RELEASE ---
        var elapsed = currentTime - (isTopCircle ? LaunchkeyMini.topCirclePressedTime : LaunchkeyMini.bottomCirclePressedTime);

        if (isTopCircle) {
            LaunchkeyMini.topCircleHeld = false;
        } else {
            LaunchkeyMini.bottomCircleHeld = false;
        }

        if (elapsed < LaunchkeyMini.LONG_PRESS_THRESHOLD) {
            if (!LaunchkeyMini.overlayPadInteracted) {
                if (isTopCircle) {
                    LaunchkeyMini.currentKnobMode = (LaunchkeyMini.currentKnobMode + 1) % 4;
                } else {
                    LaunchkeyMini.currentPadPage = (LaunchkeyMini.currentPadPage + 1) % 6;
                }
                LaunchkeyMini.renderOverlay();
            }

            // Standard short-release fallback safety timer
            if (LaunchkeyMini.timerId) {
                engine.stopTimer(LaunchkeyMini.timerId);
            }
            LaunchkeyMini.timerId = engine.beginTimer(LaunchkeyMini.SINGLE_PRESS_DELAY, LaunchkeyMini.timeoutOverlay, true);
        } else {
            // Action: Long Hold Release.
            // Only drop the menu instantly if both buttons are released
            if (!LaunchkeyMini.topCircleHeld && !LaunchkeyMini.bottomCircleHeld) {
                print("Long Press released. Closing menu overlay layout instantly.");
                LaunchkeyMini.isOverlayActive = false;
                LaunchkeyMini.renderCurrentPage();
            }
        }
    }
};

/**
 * Handles incoming pad actions. Intercepts hits if an overlay is active
 */
LaunchkeyMini.handlePad = function(channel, control, value, status, group) {
    var padIndex = LaunchkeyMini.getPadIndex(control);
    if (padIndex === -1) return;

    var isNoteOn = (status === MIDI.NOTE_ON && value > 0);

    // Overlay is active, intercept.
    if (LaunchkeyMini.isOverlayActive) {
        for (var i = 0; i < 16; i++) {
            LaunchkeyMini.padMoments[i] = false;
        }

        if (!isNoteOn) return;

        LaunchkeyMini.overlayPadInteracted = true;

        if (LaunchkeyMini.timerId) {
            engine.stopTimer(LaunchkeyMini.timerId);
            LaunchkeyMini.timerId = null;
        }

        var isHardwareButtonHeld = LaunchkeyMini.topCircleHeld || LaunchkeyMini.bottomCircleHeld;

        if (!isHardwareButtonHeld) {
            LaunchkeyMini.timerId = engine.beginTimer(LaunchkeyMini.SINGLE_PRESS_DELAY, LaunchkeyMini.timeoutOverlay, true);
        }

        var changed = false;

        // Process column-strip evaluations for Pad Pages
        if (padIndex === 0 || padIndex === 8)  { LaunchkeyMini.currentPadPage = 0; changed = true; }
        if (padIndex === 1 || padIndex === 9)  { LaunchkeyMini.currentPadPage = 1; changed = true; }
        if (padIndex === 2 || padIndex === 10) { LaunchkeyMini.currentPadPage = 2; changed = true; }
        if (padIndex === 3 || padIndex === 11) { LaunchkeyMini.currentPadPage = 3; changed = true; }
        if (padIndex === 4 || padIndex === 12) { LaunchkeyMini.currentPadPage = 4; changed = true; }
        if (padIndex === 5 || padIndex === 13) { LaunchkeyMini.currentPadPage = 5; changed = true; }

        if (padIndex === 6)  { LaunchkeyMini.currentKnobMode = 0; changed = true; }
        if (padIndex === 7)  { LaunchkeyMini.currentKnobMode = 1; changed = true; }
        if (padIndex === 14) { LaunchkeyMini.currentKnobMode = 2; changed = true; }
        if (padIndex === 15) { LaunchkeyMini.currentKnobMode = 3; changed = true; }

        if (changed) {
            print("Menu update -> Pad Page: " + (LaunchkeyMini.currentPadPage + 1) + " | Knob Mode: " + (LaunchkeyMini.currentKnobMode + 1));
            LaunchkeyMini.renderOverlay();
        }
        return;
    }

    LaunchkeyMini.processPerformancePad(padIndex, isNoteOn, LaunchkeyMini.currentPadPage);
};


/**
 * Handles the four navigation buttons. Up/Down to scroll, Left/Right to load to Deck 1 or 2 respectively.
 * Supports keyboard-style hold-to-repeat for rapid library scrolling.
 */
LaunchkeyMini.handleNav = function(channel, control, value, status, group) {
    var isNoteOn = (value > 0);

    switch(control) {
        case MIDI.SCENE_UP:
            LaunchkeyMini.handleHoldToRepeat("lib_scroll_up", isNoteOn, function() {
                engine.setValue("[Library]", "MoveUp", 1);
            });
            break;

        case MIDI.SCENE_DOWN:
            LaunchkeyMini.handleHoldToRepeat("lib_scroll_down", isNoteOn, function() {
                engine.setValue("[Library]", "MoveDown", 1);
            });
            break;

    }

    if (!isNoteOn) return;

    switch(control) {
        case MIDI.TRACK_LEFT:
            engine.setValue("[Channel1]", "LoadSelectedTrack", 1);
            break;

        case MIDI.TRACK_RIGHT:
            engine.setValue("[Channel2]", "LoadSelectedTrack", 1);
            break;
    }
};


/**
 * Directs performance inputs to their corresponding layouts
 */
LaunchkeyMini.processPerformancePad = function(padIndex, isNoteOn, velocity) {
    switch (LaunchkeyMini.currentPadPage) {
        case 0:
            LaunchkeyMini.processPageOneTransport(padIndex, isNoteOn, velocity);
            break;
        case 1:
            LaunchkeyMini.processPageTwoHotcues(padIndex, isNoteOn, velocity);
            break;
        case 2:
            LaunchkeyMini.processPageThreeLoops(padIndex, isNoteOn, velocity);
            break;
        case 3:
            LaunchkeyMini.processPageFourJump(padIndex, isNoteOn, velocity);
            break;
        case 4:
            LaunchkeyMini.processPageFiveSamplers(padIndex, isNoteOn, velocity);
            break;
        case 5:
            LaunchkeyMini.processPageSixFX(padIndex, isNoteOn, velocity);
            break;
    }
};

/* =========================================================================
 * PERFORMANCE LAYER RENDER TARGETS
 * ========================================================================= */

/**
 * Refreshes the LEDs to display active performance feedback values
 */
LaunchkeyMini.renderCurrentPage = function(skipClear = false) {
    if (!skipClear) LaunchkeyMini.clearAllPads();

    switch (LaunchkeyMini.currentPadPage) {
        case 0:
            LaunchkeyMini.renderPageOneTransport();
            break;
        case 1:
            LaunchkeyMini.renderPageTwoHotcues();
            break;
        case 2:
            LaunchkeyMini.renderPageThreeLoops();
            break;
        case 3:
            LaunchkeyMini.renderPageFourJump();
            break;
        case 4:
            LaunchkeyMini.renderPageFiveSamplers();
            break;
        case 5:
            LaunchkeyMini.renderPageSixFX();
            break;
    }

    LaunchkeyMini.updatePageIndicator()
};

LaunchkeyMini.updatePageIndicator = function() {
    // the makeColor function takes in a Red/Green value from range [0, 3]
    // dimmest value 1 vs brightest value 3 is barely noticeable, so value 2 ended up not being used
    var padPageColors = [
        LaunchkeyMini.makeColor(0, 0), // Transport
        LaunchkeyMini.makeColor(3, 3), // Hotcue
        LaunchkeyMini.makeColor(0, 3), // Beat Loop
        LaunchkeyMini.makeColor(3, 0), // Beat Jump
        LaunchkeyMini.makeColor(1, 3), // Sampler
        LaunchkeyMini.makeColor(3, 1)  // FX Control
    ]

    var knobModeColors = [
        LaunchkeyMini.makeColor(0, 0), // Mixer (EQ Priority)
        LaunchkeyMini.makeColor(0, 3), // Mixer (Filter Priority)
        LaunchkeyMini.makeColor(3, 1), // FX Control
        LaunchkeyMini.makeColor(3, 0)  // Master and Track Utility
    ]

    // Top Circle
    midi.sendShortMsg(MIDI.NOTE_ON, MIDI.CIRCLE_TOP, knobModeColors[LaunchkeyMini.currentKnobMode]);

    // Bottom Circle
    midi.sendShortMsg(MIDI.NOTE_ON, MIDI.CIRCLE_BOTTOM, padPageColors[LaunchkeyMini.currentPadPage]);
}


/**
 * Global engine listener callback pipeline, basically "draw screen without clearing the pad"
 */
LaunchkeyMini.onEngineStateChange = function(value, group, control) {
    if (!LaunchkeyMini.isOverlayActive) {
        LaunchkeyMini.renderCurrentPage(true);
    }
};


/* =========================================================================
 * MULTI-MODE KNOBS
 * ========================================================================= */

/**
 * Potentiometer Curve Scaler with Adaptive Hysteresis
 */
LaunchkeyMini.getScaledKnob = function(ccValue, curveType, radius) {
    var midiCenter = 63.5;
    var lowerBound = midiCenter - radius;
    var upperBound = midiCenter + radius;

    // --- BIPOLAR EQUALIZERS & FILTERS (0.0 -> 0.5 -> 1.0) ---
    if (curveType === "bipolar") {
        if (ccValue >= lowerBound && ccValue <= upperBound) return 0.5;
        if (ccValue < lowerBound) return (ccValue / lowerBound) * 0.5;
        return 0.5 + ((ccValue - upperBound) / (127 - upperBound)) * 0.5;
    }

    // --- MASTER BALANCE CONTROL (-1.0 -> 0.0 -> 1.0) ---
    if (curveType === "bipolarBalance") {
        if (ccValue >= lowerBound && ccValue <= upperBound) return 0.0;
        if (ccValue < lowerBound) return -1.0 + (ccValue / lowerBound);
        return ((ccValue - upperBound) / (127 - upperBound));
    }

    // --- INVERTED BALANCE CONTROL (1.0 -> 0.0 -> -1.0) ---
    if (curveType === "bipolarBalanceInverted") {
        if (ccValue >= lowerBound && ccValue <= upperBound) return 0.0;
        if (ccValue < lowerBound) return 1.0 - (ccValue / lowerBound);
        return -((ccValue - upperBound) / (127 - upperBound));
    }

    // --- STANDARD EQs (0.0 -> 1.0 Unity Deadzone -> 2.0 Max Boost) ---
    if (curveType === "unipolarEQ") {
        if (ccValue >= lowerBound && ccValue <= upperBound) return 1.0;
        if (ccValue < lowerBound) return (ccValue / lowerBound) * 1.0;
        return 1.0 + ((ccValue - upperBound) / (127 - upperBound)) * 1.0;
    }

    // NOTE: The exponents are kind of eyeballed. I genuinely don't know what they actually are

    // --- PRE-GAIN / TRIM (0.0 -> 1.0 -> 4.0), Non Linear ---
    if (curveType === "unipolarGain") {
        if (ccValue >= lowerBound && ccValue <= upperBound) return 1.0;
        if (ccValue < lowerBound) return Math.pow(ccValue / lowerBound, 1.5);
        return 1.0 + Math.pow(fraction = (ccValue - upperBound) / (127 - upperBound), 2) * 3.0;
    }

    // --- MASTER & HEADPHONE LEVELS (0.0 -> 1.0 -> 5.0), Non Linear ---
    if (curveType === "unipolarMasterGain") {
        if (ccValue >= lowerBound && ccValue <= upperBound) return 1.0;
        if (ccValue < lowerBound) return Math.pow(ccValue / lowerBound, 1.5);
        return 1.0 + Math.pow((ccValue - upperBound) / (127 - upperBound), 2) * 4.0;
    }

    // --- VOLUME FADERS (0.0 -> 1.0), Non Linear ---
    if (curveType === "powTwo") {
        return Math.pow(ccValue / 127.0, 2);
    }
    // --- STANDARD LINEAR PASS-THROUGH (0.0 -> 1.0) ---
    return ccValue / 127.0;
};

/**
 * Handles incoming pot rotations using soft takeover mechanics with cross-layer tracking
 */
LaunchkeyMini.handlePot = function(channel, control, value, status, group) {
    var knobIndex = control - MIDI.POT_START;
    if (knobIndex < 0 || knobIndex > 7) return;

    var isDeckTwo = knobIndex >= 4;
    var relKnob = isDeckTwo ? (knobIndex - 4) : knobIndex;
    var chNum = isDeckTwo ? 2 : 1;

    var chStr = "[Channel" + chNum + "]";
    var eqStr = "[EqualizerRack1_" + chStr + "_Effect1]";
    var qfxStr = "[QuickEffectRack1_" + chStr + "]";
    var fxUnitStr = "[EffectRack1_EffectUnit" + chNum + "]";

    /* NOTE FOR FUTURE TRAVELERS: If you must remap these into something else, refer to both:
     * - Mixxx manual https://manual.mixxx.org/2.5/en/chapters/appendix/mixxx_controls
     * - The getScaledKnob function above
     */

    // Modes 0, 1, and 2 are channel-split
    var localModes = [
        // MODE 1: Mixer
        [
            { group: eqStr, key: "parameter1", curve: "unipolarGain" }, // Low
            { group: eqStr, key: "parameter2", curve: "unipolarGain" }, // Mid
            { group: eqStr, key: "parameter3", curve: "unipolarGain" }, // High
            { group: chStr, key: "volume",     curve: "powTwo" }        // Channel Fader
        ],
        // MODE 2: EQ Unit
        [
            { group: eqStr,  key: "parameter1", curve: "unipolarGain" }, // Low
            { group: eqStr,  key: "parameter2", curve: "unipolarGain" }, // Mid
            { group: eqStr,  key: "parameter3", curve: "unipolarGain" }, // High
            { group: qfxStr, key: "super1",     curve: "bipolar" }       // QFX
        ],
        // MODE 3: Effects Control
        [
            { group: fxUnitStr + "_Effect1", key: "meta", curve: "linear" }, // FX 1 Knob
            { group: fxUnitStr + "_Effect2", key: "meta", curve: "linear" }, // FX 2 Knob
            { group: fxUnitStr + "_Effect3", key: "meta", curve: "linear" }, // FX 3 Knob
            { group: fxUnitStr,              key: "mix",  curve: "linear" }  // Dry/Wet
        ]
    ];

    // MODE 4: Master (left half) and Deck Utility (right half)
    var globalMode = [
        { group: "[Master]",   key: "gain",     curve: "unipolarMasterGain" },
        { group: "[Master]",   key: "balance",  curve: "bipolarBalance" },
        { group: "[Master]",   key: "headGain", curve: "unipolarMasterGain" },
        { group: "[Master]",   key: "headMix",  curve: "bipolarBalance" },
        { group: "[Channel1]", key: "pregain",  curve: "unipolarGain" },
        { group: "[Channel2]", key: "pregain",  curve: "unipolarGain" },
        { group: "[Channel1]", key: "rate",     curve: "bipolarBalanceInverted" },
        { group: "[Channel2]", key: "rate",     curve: "bipolarBalanceInverted" }
    ];

    var currentMode = LaunchkeyMini.currentKnobMode;
    var targetMapping = null;

    if (currentMode < 0 || currentMode > 3) return;

    targetMapping = currentMode === 3 ? globalMode[knobIndex] : localModes[currentMode][relKnob]

    if (!targetMapping) return;

    var targetGroup = targetMapping.group;
    var targetKey = targetMapping.key;
    var curveType = targetMapping.curve || "linear";
    var deadzoneSteps = 4.5;

    var lastTarget = LaunchkeyMini.lastKnobTargets[knobIndex];

    if (lastTarget.group !== "" && (lastTarget.group !== targetGroup || lastTarget.key !== targetKey)) {
        engine.softTakeoverIgnoreNextValue(lastTarget.group, lastTarget.key);
    }

    lastTarget.group = targetGroup;
    lastTarget.key = targetKey;

    var scaledValue = LaunchkeyMini.getScaledKnob(value, curveType, deadzoneSteps);
    engine.setValue(targetGroup, targetKey, scaledValue);
};

/* =========================================================================
 * PERFORMANCE PAD PAGES
 * ========================================================================= */

/**
 * Page 1 - Transport Grid with Horizontal Nudges & Context-Aware Loop Management
 * [ Pad 00: Set Loop Pt ] [ Pad 01: Loop Toggle ] [ Pad 02: 1-Bt Back ] [ Pad 03: 1-Bt Fwd   ]
 * [ Pad 08: Sync        ] [ Pad 09: Cue         ] [ Pad 10: Play      ] [ Pad 11: PFL Toggle ]
 *
 * (Deck 2 is offset horizontally by 4 columns)
 */
LaunchkeyMini.processPageOneTransport = function(padIndex, isNoteOn, velocity) {
    var actionVal = isNoteOn ? 1 : 0;
    LaunchkeyMini.padMoments[padIndex] = isNoteOn;

    // --- CHANNEL & INDEX MAPPING ---
    var isDeckTwo = (padIndex >= 4 && padIndex <= 7) || (padIndex >= 12 && padIndex <= 15);
    var ch = isDeckTwo ? "[Channel2]" : "[Channel1]";
    var relativeIndex = isDeckTwo ? (padIndex - 4) : padIndex;

    var isTrackLoaded = engine.getValue(ch, "track_loaded");
    if (!isTrackLoaded) {
        return;
    }

    // State Keys
    var timerKey    = isDeckTwo ? "syncTimerIdCh2" : "syncTimerIdCh1";
    var loopStateKey = isDeckTwo ? "isSetLoopEndCh2" : "isSetLoopEndCh1";
    var exitGateKey  = isDeckTwo ? "isExitingLoopCh1" : "isExitingLoopCh2";

    switch(relativeIndex) {
        // --- Ableton Live Clip Style Looping ---
        case 0:
            if (isNoteOn) {
                // ACTIVE LOOP EXIT
                if (engine.getValue(ch, "loop_enabled")) {
                    engine.setValue(ch, "loop_enabled", 0);
                    LaunchkeyMini[loopStateKey] = false;
                    LaunchkeyMini[exitGateKey] = true;
                    break;
                }

                LaunchkeyMini[exitGateKey] = false;

                // STEP 1: PRESS TO SET LOOP IN
                if (!LaunchkeyMini[loopStateKey]) {
                    engine.setValue(ch, "loop_end_position", -1); // Evict ghost loops
                    engine.setValue(ch, "loop_in", 1);
                }
                // STEP 2: LOOP OUT
                else {
                    engine.setValue(ch, "loop_out", 1);

                    // This next bit is for the "hold to extend,"
                    // While useful sometimes, it has the unfortunate side effect of rounding everything to the _next_
                    // beat grid, usually resulting in a loop length 1 beat longer than expected. May be more useful
                    // for unquantized loops.

                    // engine.setValue(ch, "loop_out", 0);
                    // engine.setValue(ch, "loop_out", 1);
                }
            } else {
                // SWALLOW EXIT RELEASE
                if (LaunchkeyMini[exitGateKey]) {
                    LaunchkeyMini[exitGateKey] = false;
                    break;
                }

                // RELEASE TO LATCH STEP 1 OR STEP 2
                if (!LaunchkeyMini[loopStateKey]) {
                    engine.setValue(ch, "loop_in", 0);
                    LaunchkeyMini[loopStateKey] = true;
                } else {
                    engine.setValue(ch, "loop_out", 0);
                    LaunchkeyMini[loopStateKey] = false;
                }
            }
            break;

        case 1:
            // Reloop / Loop Toggle (Only fires if a loop layout actually exists)
            if (isNoteOn && engine.getValue(ch, "loop_start_position") !== -1 && engine.getValue(ch, "loop_end_position") !== -1) {
                engine.setValue(ch, "reloop_toggle", 1);
            }
            break;

        // --- HORIZONTAL PERFORMANCE NUDGES ---
        case 2:
            LaunchkeyMini.handleHoldToRepeat(ch + "_jump_back", isNoteOn, function() {
                engine.setValue(ch, "beatjump_1_backward", 1);
                engine.setValue(ch, "beatjump_1_backward", 0);
            });
            break;

        case 3:
            LaunchkeyMini.handleHoldToRepeat(ch + "_jump_fwd", isNoteOn, function() {
                engine.setValue(ch, "beatjump_1_forward", 1);
                engine.setValue(ch, "beatjump_1_forward", 0);
            });
            break;

        // --- CORE TRANSPORT & HEADPHONES ---
        case 8:
            if (isNoteOn) {
                if (engine.getValue(ch, "sync_enabled")) {
                    engine.setValue(ch, "sync_enabled", 0);
                } else {
                    engine.setValue(ch, "beatsync", 1);

                    LaunchkeyMini[timerKey] = engine.beginTimer(500, function() {
                        engine.setValue(ch, "sync_enabled", 1);
                        LaunchkeyMini[timerKey] = null;
                        print("Sync Lock latched on " + ch);
                    }, true);
                }
            } else if (LaunchkeyMini[timerKey]) {
                engine.stopTimer(LaunchkeyMini[timerKey]);
                LaunchkeyMini[timerKey] = null;
            }
            break;

        case 9:
            engine.setValue(ch, "cue_default", actionVal);
            break;

        case 10:
            if (isNoteOn) {
                engine.setValue(ch, "play", !engine.getValue(ch, "play"));
            }
            break;

        case 11:
            if (isNoteOn) {
                engine.setValue(ch, "pfl", !engine.getValue(ch, "pfl"));
            }
            break;
    }

    LaunchkeyMini.renderPageOneTransport();
};

LaunchkeyMini.renderPageOneTransport = function() {
    var off             = 0;
    var colorPlay       = LaunchkeyMini.makeColor(0, 1);
    var colorPlaying    = LaunchkeyMini.makeColor(0, 3);
    var colorSync       = LaunchkeyMini.makeColor(1, 0);
    var colorSyncActive = LaunchkeyMini.makeColor(3, 0);
    var colorCue        = LaunchkeyMini.makeColor(1, 1);
    var colorCueActive  = LaunchkeyMini.makeColor(2, 3);

    var colorNoLoop     = LaunchkeyMini.makeColor(3, 1);
    var colorLoop       = LaunchkeyMini.makeColor(0, 1);
    var colorLoopActive = LaunchkeyMini.makeColor(0, 3);

    var colorPFL        = LaunchkeyMini.makeColor(0, 0);
    var colorPFLActive  = LaunchkeyMini.makeColor(1, 3);

    var decks = ["[Channel1]", "[Channel2]"];

    var relativePads = [0, 1, 2, 3, 8, 9, 10, 11];

    for (var d = 0; d < decks.length; d++) {
        var ch = decks[d];
        var offset = (d === 1) ? 4 : 0;

        // Lights out when this bit isn't loaded
        var isTrackLoaded = engine.getValue(ch, "track_loaded");
        if (!isTrackLoaded) {
            for (var i = 0; i < relativePads.length; i++) {
                var hardwarePad = relativePads[i] + offset;
                midi.sendShortMsg(MIDI.NOTE_ON, LaunchkeyMini.getPadNote(hardwarePad), off);
            }
            continue;
        }

        var isLooped     = engine.getValue(ch, "loop_enabled");
        var hasLoopIn    = engine.getValue(ch, "loop_start_position") !== -1;
        var hasLoopOut   = engine.getValue(ch, "loop_end_position") !== -1;
        var loopStateKey = (d === 1) ? "isSetLoopEndCh2" : "isSetLoopEndCh1";

        // Pad 0 does like 3 things, give it different color per function.
        // More precisely, the colors indicate what it *will* do when pressed.

        // Pad 0 is "set start point"
        var colorPad0 = off;

        // Pad 0 is "set end point"
        if (LaunchkeyMini[loopStateKey] && hasLoopIn && !hasLoopOut) {
            colorPad0 = colorLoop;
        }

        // Pad 0 is "exit loop"
        if (isLooped) {
            colorPad0 = colorLoopActive;
        }

        // Pad 1 (Reloop) gets the same color as Pad 0 (Set Loop Point) because they're kinda the same button
        var colorPad1 = isLooped ? colorLoopActive : ((hasLoopIn && hasLoopOut) ? colorLoop : colorNoLoop);

        for (var i = 0; i < relativePads.length; i++) {
            var relativePad = relativePads[i];
            var hardwarePad = relativePad + offset;
            var finalColor  = off;

            switch (relativePad) {
                case 0:
                    finalColor = colorPad0;
                    break;
                case 1:
                    finalColor = colorPad1;
                    break;
                case 2:
                case 3:
                    // Both pads 2 and 3 track their transient physical down states
                    finalColor = LaunchkeyMini.padMoments[hardwarePad] ? colorSyncActive : colorSync;
                    break;
                case 8:
                    finalColor = engine.getValue(ch, "sync_enabled") ? colorSyncActive : colorSync;
                    break;
                case 9:
                    finalColor = engine.getValue(ch, "cue_indicator") ? colorCueActive : colorCue;
                    break;
                case 10:
                    finalColor = engine.getValue(ch, "play_indicator") ? colorPlaying : colorPlay;
                    break;
                case 11:
                    finalColor = engine.getValue(ch, "pfl") ? colorPFLActive : colorPFL;
                    break;
            }

            midi.sendShortMsg(MIDI.NOTE_ON, LaunchkeyMini.getPadNote(hardwarePad), finalColor);
        }
    }
};

/**
 * Page 2 - Dual-Deck 8-Hotcue Engine with Asymmetric Chording & Deletion Logic
 * Surprisingly complicated for something that feels simple.
 *
 * Press an empty pad to set it, Press a populated pad to go to it, hold it to preview.
 * While holding, you can hold any other pad to delete the first one you hold.
 *
 * Bulk of the code here is to handle the specifics of the deletion logic.
 * Trying to optimize for pressing/holding one hotcue button at a time.
 *
 * It wont help if you just kinda spam hold the hotcue buttons,
 * but there's only so many handholding one can do.
 */
LaunchkeyMini.processPageTwoHotcues = function(padIndex, isNoteOn, velocity) {
    LaunchkeyMini.padMoments[padIndex] = isNoteOn;

    var getPadDetails = function(p) {
        var isDeckTwo = (p >= 4 && p <= 7) || (p >= 12 && p <= 15);
        var ch = isDeckTwo ? "[Channel2]" : "[Channel1]";
        var relativeIndex = isDeckTwo ? (p - 4) : p;
        var num = -1;
        if (relativeIndex >= 0 && relativeIndex <= 3) {
            num = relativeIndex + 1;
        } else if (relativeIndex >= 8 && relativeIndex <= 11) {
            num = (relativeIndex - 8) + 5;
        }
        return { ch: ch, num: num };
    };

    var details = getPadDetails(padIndex);
    if (details.num === -1) return;

    var ch = details.ch;
    var hotcueNumber = details.num;

    if (isNoteOn) {
        if (LaunchkeyMini.deleteStandby && LaunchkeyMini.hotcueHoldPad !== -1 && LaunchkeyMini.hotcueHoldPad !== padIndex) {
            var masterPad = LaunchkeyMini.hotcueHoldPad;
            var secondPad = padIndex;

            LaunchkeyMini.hotcuePendingPad = secondPad;

            if (LaunchkeyMini.hotcueVerifyDeleteTimer) {
                engine.stopTimer(LaunchkeyMini.hotcueVerifyDeleteTimer);
            }

            LaunchkeyMini.hotcueVerifyDeleteTimer = engine.beginTimer(LaunchkeyMini.HOTCUE_HOLD_DELAY, function() {
                if (LaunchkeyMini.padMoments[masterPad] && LaunchkeyMini.padMoments[secondPad]) {
                    var mDetails = getPadDetails(masterPad);
                    if (mDetails.num !== -1) {
                        engine.setValue(mDetails.ch, "hotcue_" + mDetails.num + "_activate", 0);
                        engine.setValue(mDetails.ch, "hotcue_" + mDetails.num + "_clear", 1);
                        print("Verified Dual-Hold: Hotcue " + mDetails.num + " deleted on " + mDetails.ch);
                        LaunchkeyMini.hotcueDeletedPads[masterPad] = true;
                    }
                }
                LaunchkeyMini.hotcueVerifyDeleteTimer = null;
                LaunchkeyMini.hotcuePendingPad = -1;
                LaunchkeyMini.renderPageTwoHotcues();
            }, true);

            LaunchkeyMini.renderPageTwoHotcues();
            return;
        }

        engine.setValue(ch, "hotcue_" + hotcueNumber + "_activate", 1);

        if (LaunchkeyMini.hotcueHoldPad === -1 || LaunchkeyMini.hotcueHoldPad === undefined) {
            LaunchkeyMini.hotcueHoldPad = padIndex;
            LaunchkeyMini.deleteStandby = false;

            if (LaunchkeyMini.hotcueDeleteTimer) {
                engine.stopTimer(LaunchkeyMini.hotcueDeleteTimer);
            }
            LaunchkeyMini.hotcueDeleteTimer = engine.beginTimer(LaunchkeyMini.HOTCUE_HOLD_DELAY, function() {
                LaunchkeyMini.deleteStandby = true;
                LaunchkeyMini.renderPageTwoHotcues();
            }, true);
        }

    } else {
        // --- RELEASE HANDLING (NOTE OFF) ---

        // 1. Clean up deletion modifiers immediately if the secondary pad drops early
        if (LaunchkeyMini.hotcuePendingPad === padIndex) {
            if (LaunchkeyMini.hotcueVerifyDeleteTimer) {
                engine.stopTimer(LaunchkeyMini.hotcueVerifyDeleteTimer);
                LaunchkeyMini.hotcueVerifyDeleteTimer = null;
            }
            LaunchkeyMini.hotcuePendingPad = -1;
            engine.setValue(ch, "hotcue_" + hotcueNumber + "_activate", 0);
            LaunchkeyMini.renderPageTwoHotcues();
            return;
        }

        // 2. Clean up the primary tracking asset if it is released
        if (LaunchkeyMini.hotcueHoldPad === padIndex) {
            // Check if Pad B is waiting for a handoff before resetting everything
            if (LaunchkeyMini.hotcuePendingPad !== -1 && LaunchkeyMini.hotcuePendingPad !== undefined) {
                var pendingPad = LaunchkeyMini.hotcuePendingPad;

                // Stop the deletion verification
                if (LaunchkeyMini.hotcueVerifyDeleteTimer) {
                    engine.stopTimer(LaunchkeyMini.hotcueVerifyDeleteTimer);
                    LaunchkeyMini.hotcueVerifyDeleteTimer = null;
                }

                // Kill Pad A's audio safely
                engine.setValue(ch, "hotcue_" + hotcueNumber + "_activate", 0);

                // Hand the torch to Pad B if it's still being physically held down
                if (LaunchkeyMini.padMoments[pendingPad]) {
                    var pDetails = getPadDetails(pendingPad);
                    if (pDetails.num !== -1) {
                        // Activate Pad B's audio instantly
                        engine.setValue(pDetails.ch, "hotcue_" + pDetails.num + "_activate", 1);

                        LaunchkeyMini.hotcueHoldPad = pendingPad;
                        LaunchkeyMini.deleteStandby = false;

                        // Start a brand new standard hold timer for Pad B
                        if (LaunchkeyMini.hotcueDeleteTimer) {
                            engine.stopTimer(LaunchkeyMini.hotcueDeleteTimer);
                        }
                        LaunchkeyMini.hotcueDeleteTimer = engine.beginTimer(LaunchkeyMini.HOTCUE_HOLD_DELAY, function() {
                            LaunchkeyMini.deleteStandby = true;
                            LaunchkeyMini.renderPageTwoHotcues();
                        }, true);
                    }
                }
                LaunchkeyMini.hotcuePendingPad = -1;
                LaunchkeyMini.renderPageTwoHotcues();
                return;
            }

            // Standard single pad release fallback (No pending pad waiting)
            else {
                if (LaunchkeyMini.hotcueDeleteTimer) {
                    engine.stopTimer(LaunchkeyMini.hotcueDeleteTimer);
                    LaunchkeyMini.hotcueDeleteTimer = null;
                }
                LaunchkeyMini.deleteStandby = false;
                LaunchkeyMini.hotcueHoldPad = -1;

                if (LaunchkeyMini.hotcueDeletedPads) {
                    LaunchkeyMini.hotcueDeletedPads[padIndex] = false;
                }
            }
        }

        // 3. ALWAYS release the Mixxx hotcue state regardless of which pad fired the Note Off.
        engine.setValue(ch, "hotcue_" + hotcueNumber + "_activate", 0);
        LaunchkeyMini.renderPageTwoHotcues();
        return;
    }

    LaunchkeyMini.renderPageTwoHotcues();
};

LaunchkeyMini.renderPageTwoHotcues = function() {
    var off = 0;
    var colorHotcue = LaunchkeyMini.makeColor(1, 1);
    var colorHotcuePressed = LaunchkeyMini.makeColor(3, 3);
    var colorHotcueHeld = LaunchkeyMini.makeColor(3, 2);
    var colorHotcueDeleted = LaunchkeyMini.makeColor(3, 0);

    var decks = ["[Channel1]", "[Channel2]"];

    for (var d = 0; d < decks.length; d++) {
        var ch = decks[d];
        var offset = (d === 1) ? 4 : 0;

        var isTrackLoaded = engine.getValue(ch, "track_loaded");

        for (var h = 1; h <= 8; h++) {
            var hasCue = engine.getValue(ch, "hotcue_" + h + "_enabled");
            var padTarget = -1;
            if (h >= 1 && h <= 4) {
                padTarget = (h - 1) + offset;
            } else if (h >= 5 && h <= 8) {
                padTarget = (h - 5) + 8 + offset;
            }

            if (padTarget === -1) continue;

            if (!isTrackLoaded) {
                midi.sendShortMsg(MIDI.NOTE_ON, LaunchkeyMini.getPadNote(padTarget), off);
                continue;
            }

            if (LaunchkeyMini.hotcueDeletedPads && LaunchkeyMini.hotcueDeletedPads[padTarget]) {
                midi.sendShortMsg(MIDI.NOTE_ON, LaunchkeyMini.getPadNote(padTarget), colorHotcueDeleted);
            } else if (padTarget === LaunchkeyMini.hotcueHoldPad && LaunchkeyMini.deleteStandby) {
                midi.sendShortMsg(MIDI.NOTE_ON, LaunchkeyMini.getPadNote(padTarget), colorHotcueHeld);
            } else if (LaunchkeyMini.padMoments[padTarget]) {
                midi.sendShortMsg(MIDI.NOTE_ON, LaunchkeyMini.getPadNote(padTarget), hasCue ? colorHotcuePressed : off);
            } else {
                midi.sendShortMsg(MIDI.NOTE_ON, LaunchkeyMini.getPadNote(padTarget), hasCue ? colorHotcue : off);
            }
        }
    }
};


/**
 * Page 3 - Dual-Deck Beat Loop Grid Engine (1/4 to 32 Beats)
 * [ Pad 00: 1/4 ] [ Pad 01: 1/2 ] [ Pad 2:  1  ] [ Pad 03: 2  ]
 * [ Pad 08: 4   ] [ Pad 09: 8   ] [ Pad 10: 16 ] [ Pad 11: 32 ]
 *
 * (Deck 2 is offset by 4)
 */
LaunchkeyMini.processPageThreeLoops = function(padIndex, isNoteOn, velocity) {
    var isDeckTwo = (padIndex >= 4 && padIndex <= 7) || (padIndex >= 12 && padIndex <= 15);
    var ch = isDeckTwo ? "[Channel2]" : "[Channel1]";
    var relativeIndex = isDeckTwo ? (padIndex - 4) : padIndex;

    var loopSizes = {
        0: 0.25, 1: 0.5, 2: 1,  3: 2,
        8: 4,    9: 8,   10: 16, 11: 32
    };

    var targetSize = loopSizes[relativeIndex];

    if (targetSize !== undefined && isNoteOn) {
        engine.setValue(ch, "beatloop_" + targetSize + "_toggle", 1);
    }

    LaunchkeyMini.renderPageThreeLoops();
};

LaunchkeyMini.renderPageThreeLoops = function() {
    var off         = 0;
    var colorBG     = LaunchkeyMini.makeColor(0, 1);
    var colorActive = LaunchkeyMini.makeColor(2, 3);

    var decks = ["[Channel1]", "[Channel2]"];

    var relativePads = [0, 1, 2, 3, 8, 9, 10, 11];
    var sizes        = ["0.25", "0.5", "1", "2", "4", "8", "16", "32"];

    for (var d = 0; d < decks.length; d++) {
        var ch = decks[d];
        var offset = d * 4;

        var isTrackLoaded = engine.getValue(ch, "track_loaded");
        if (!isTrackLoaded) {
            for (var i = 0; i < relativePads.length; i++) {
                var hardwarePad = relativePads[i] + offset;
                midi.sendShortMsg(MIDI.NOTE_ON, LaunchkeyMini.getPadNote(hardwarePad), off);
            }
            continue;
        }

        for (var i = 0; i < sizes.length; i++) {
            var sizeStr = sizes[i];
            var relativePad = relativePads[i];

            var hardwarePad = relativePad + offset;

            var isLoopSizeActive = engine.getValue(ch, "beatloop_" + sizeStr + "_enabled");
            midi.sendShortMsg(MIDI.NOTE_ON, LaunchkeyMini.getPadNote(hardwarePad), isLoopSizeActive ? colorActive : colorBG);
        }
    }
};

/**
 * Page 4 - Dual-Deck Beat Jump Navigation Engine (4 to 32 Beats or 1 to 4 bars)
 * [ Pad 00: 4 beat back  ] [ Pad 01: 4 beat forwards  ] [ Pad 2: 8 beat back   ] [ Pad 03: 8 beat forwards  ]
 * [ Pad 08: 16 beat back ] [ Pad 09: 16 beat forwards ] [ Pad 10: 32 beat back ] [ Pad 11: 32 beat forwards ]
 *
 * (Deck 2 is offset by 4)
 */
LaunchkeyMini.processPageFourJump = function(padIndex, isNoteOn, velocity) {
    var actionVal = isNoteOn ? 1 : 0;
    LaunchkeyMini.padMoments[padIndex] = isNoteOn;

    var isDeckTwo = (padIndex >= 4 && padIndex <= 7) || (padIndex >= 12 && padIndex <= 15);
    var ch = isDeckTwo ? "[Channel2]" : "[Channel1]";

    var relativeIndex = isDeckTwo ? (padIndex - 4) : padIndex;

    switch(relativeIndex) {
        case 0: engine.setValue(ch, "beatjump_4_backward", actionVal); break;
        case 1: engine.setValue(ch, "beatjump_4_forward", actionVal); break;
        case 2: engine.setValue(ch, "beatjump_8_backward", actionVal); break;
        case 3: engine.setValue(ch, "beatjump_8_forward", actionVal); break;

        case 8:  engine.setValue(ch, "beatjump_16_backward", actionVal); break;
        case 9:  engine.setValue(ch, "beatjump_16_forward", actionVal); break;
        case 10: engine.setValue(ch, "beatjump_32_backward", actionVal); break;
        case 11: engine.setValue(ch, "beatjump_32_forward", actionVal); break;
    }

    LaunchkeyMini.renderPageFourJump();
};

LaunchkeyMini.renderPageFourJump = function() {
    var off          = 0;
    var colorBG1     = LaunchkeyMini.makeColor(1, 0);
    var colorBG2     = LaunchkeyMini.makeColor(3, 0);
    var colorPressed = LaunchkeyMini.makeColor(3, 3);

    for (var padIndex = 0; padIndex < 16; padIndex++) {
        var relativeColumn = padIndex % 8;
        var ch = (relativeColumn >= 4 && relativeColumn <= 7) ? "[Channel2]" : "[Channel1]";

        if (!engine.getValue(ch, "track_loaded")) {
            midi.sendShortMsg(MIDI.NOTE_ON, LaunchkeyMini.getPadNote(padIndex), off);
            continue;
        }

        if (LaunchkeyMini.padMoments[padIndex]) {
            midi.sendShortMsg(MIDI.NOTE_ON, LaunchkeyMini.getPadNote(padIndex), colorPressed);
        } else {
            // Basic bitwise magic to make the checkerboard pattern
            midi.sendShortMsg(MIDI.NOTE_ON, LaunchkeyMini.getPadNote(padIndex), (((padIndex >> 1) ^ (padIndex >> 3)) & 1) ? colorBG2 : colorBG1);
        }
    }
};

/**
 * Page 5 - Global 16-Sampler Performance Matrix
 *
 * Sample Index is Pad Index
 * [ 00 ] [ 01 ] [ 02 ] [ 03 ] [ 04 ] [ 05 ] [ 06 ] [ 07 ]
 * [ 08 ] [ 09 ] [ 10 ] [ 11 ] [ 12 ] [ 13 ] [ 14 ] [ 15 ]
 *
 * Samples are not velocity sensitive for now. Might be implemented in the future.
 */
LaunchkeyMini.processPageFiveSamplers = function(padIndex, isNoteOn, velocity) {
    var actionVal = isNoteOn ? 1 : 0;
    LaunchkeyMini.padMoments[padIndex] = isNoteOn;

    var samplerNumber = padIndex + 1;

    if (samplerNumber >= 1 && samplerNumber <= 16) {
        var targetSamplerCh = "[Sampler" + samplerNumber + "]";
        engine.setValue(targetSamplerCh, "cue_gotoandplay", actionVal);
    }

    LaunchkeyMini.renderPageFiveSamplers();
};

LaunchkeyMini.renderPageFiveSamplers = function() {
    var colorOff           = 0;
    var colorSample        = LaunchkeyMini.makeColor(1, 3);
    var colorSamplePressed = LaunchkeyMini.makeColor(3, 3);

    for (var padIndex = 0; padIndex < 16; padIndex++) {
        var samplerNumber = padIndex + 1;
        var targetSamplerCh = "[Sampler" + samplerNumber + "]";

        var isLoaded = engine.getValue(targetSamplerCh, "track_loaded");

        if (isLoaded) {
            midi.sendShortMsg(MIDI.NOTE_ON, LaunchkeyMini.getPadNote(padIndex), LaunchkeyMini.padMoments[padIndex] ? colorSamplePressed : colorSample);
        } else {
            midi.sendShortMsg(MIDI.NOTE_ON, LaunchkeyMini.getPadNote(padIndex), colorOff);
        }
    }
};

/**
 * Page 6 - Dual FX Rack Engine Matrix
 * [ Pad 00: Enable FX Slot 1      ] [ Pad 01: Enable FX Slot 2      ] [ Pad 02: Enable FX Slot 3      ] [ Pad 03: Route Deck 1 ]
 * [ Pad 08: FX Slot 1 Next Effect ] [ Pad 09: FX Slot 2 Next Effect ] [ Pad 10: FX Slot 3 Next Effect ] [ Pad 11: Route Deck 2 ]
 *
 * To go the previous effect, hold the FX Next pad then press the pad above it.
 *
 * (FX Unit 2 is offset by 4)
 */
LaunchkeyMini.processPageSixFX = function(padIndex, isNoteOn, velocity) {
    LaunchkeyMini.padMoments[padIndex] = isNoteOn;

    var isUnitTwo = (padIndex >= 4 && padIndex <= 7) || (padIndex >= 12 && padIndex <= 15);
    var unitStr = isUnitTwo ? "EffectUnit2" : "EffectUnit1";
    var baseUnitGroup = "[EffectRack1_" + unitStr + "]";

    // javascript.
    if (!LaunchkeyMini.fxStandbyPads) LaunchkeyMini.fxStandbyPads = {};
    if (!LaunchkeyMini.fxScrollTimers) LaunchkeyMini.fxScrollTimers = {};

    // Normalize hardware indices down to relative 4x2 grid cell columns (0-3 and 8-11)
    var relativeIndex = isUnitTwo ? (padIndex - 4) : padIndex;

    if (relativeIndex >= 0 && relativeIndex <= 2) {
        var effectSlot = relativeIndex + 1;
        var slotGroup = "[EffectRack1_" + unitStr + "_Effect" + effectSlot + "]";

        if (isNoteOn) {
            // Check if its specific vertical partner pad directly below it is in standby mode
            var bottomPartner = padIndex + 8;
            if (LaunchkeyMini.fxStandbyPads[bottomPartner]) {
                engine.setValue(slotGroup, "prev_effect", 1);
                print("FX Handoff: Stepped backward on Slot " + effectSlot + " (" + unitStr + ")");
            } else {
                // Standard Toggle behavior
                var currentActive = engine.getValue(slotGroup, "enabled");
                engine.setValue(slotGroup, "enabled", !currentActive);
            }
        }
    } else if (relativeIndex === 3) {
        if (isNoteOn) {
            var currentRouting = engine.getValue(baseUnitGroup, "group_[Channel1]_enable");
            engine.setValue(baseUnitGroup, "group_[Channel1]_enable", !currentRouting);
        }
    } else if (relativeIndex >= 8 && relativeIndex <= 10) {
        var effectSlot = (relativeIndex - 8) + 1;
        var slotGroup = "[EffectRack1_" + unitStr + "_Effect" + effectSlot + "]";

        if (isNoteOn) {
            // 1. Immediately step forward
            engine.setValue(slotGroup, "next_effect", 1);

            // 2. Kill any old timer instance for this specific pad
            if (LaunchkeyMini.fxScrollTimers[padIndex]) {
                engine.stopTimer(LaunchkeyMini.fxScrollTimers[padIndex]);
            }
            LaunchkeyMini.fxStandbyPads[padIndex] = false;

            // 3. Fire an isolated timer using an IIFE closure to lock in the absolute padIndex
            (function(savedPadIndex) {
                LaunchkeyMini.fxScrollTimers[savedPadIndex] = engine.beginTimer(LaunchkeyMini.HOTCUE_HOLD_DELAY, function() {
                    LaunchkeyMini.fxStandbyPads[savedPadIndex] = true;
                    LaunchkeyMini.fxScrollTimers[savedPadIndex] = null;
                    LaunchkeyMini.renderPageSixFX();
                }, true);
            })(padIndex);

        } else {
            // Note Off handling: Clean up this specific pad's timer and standby footprint
            if (LaunchkeyMini.fxScrollTimers[padIndex]) {
                engine.stopTimer(LaunchkeyMini.fxScrollTimers[padIndex]);
                LaunchkeyMini.fxScrollTimers[padIndex] = null;
            }
            LaunchkeyMini.fxStandbyPads[padIndex] = false;
        }
    } else if (relativeIndex === 11) {
        if (isNoteOn) {
            var currentRouting = engine.getValue(baseUnitGroup, "group_[Channel2]_enable");
            engine.setValue(baseUnitGroup, "group_[Channel2]_enable", !currentRouting);
        }
    }

    LaunchkeyMini.renderPageSixFX();
};

LaunchkeyMini.renderPageSixFX = function() {
    var off                  = 0;
    var colorFXEnabled       = LaunchkeyMini.makeColor(0, 3);
    var colorFXChange        = LaunchkeyMini.makeColor(1, 1);
    var colorFXChangePressed = LaunchkeyMini.makeColor(3, 3);
    var colorUnitUnrouted    = LaunchkeyMini.makeColor(1, 0);
    var colorUnitRouted      = LaunchkeyMini.makeColor(3, 1);

    var units = ["EffectUnit1", "EffectUnit2"];

    for (var u = 0; u < units.length; u++) {
        var unitStr = units[u];
        var offset = (u === 1) ? 4 : 0;

        var p0 = 0 + offset; var p1 = 1 + offset; var p2 = 2 + offset; var p3 = 3 + offset;
        var p8 = 8 + offset; var p9 = 9 + offset; var p10 = 10 + offset; var p11 = 11 + offset;

        var fx1Enabled = engine.getValue("[EffectRack1_" + unitStr + "_Effect1]", "enabled");
        var fx2Enabled = engine.getValue("[EffectRack1_" + unitStr + "_Effect2]", "enabled");
        var fx3Enabled = engine.getValue("[EffectRack1_" + unitStr + "_Effect3]", "enabled");

        var routedToCh1 = engine.getValue("[EffectRack1_" + unitStr + "]", "group_[Channel1]_enable");
        var routedToCh2 = engine.getValue("[EffectRack1_" + unitStr + "]", "group_[Channel2]_enable");

        var p0Armed = LaunchkeyMini.fxStandbyPads[p8];
        var p1Armed = LaunchkeyMini.fxStandbyPads[p9];
        var p2Armed = LaunchkeyMini.fxStandbyPads[p10];

        var colorP0 = p0Armed ? (LaunchkeyMini.padMoments[p0] ? colorFXChangePressed : colorFXChange) : (fx1Enabled ? colorFXEnabled : off);
        var colorP1 = p1Armed ? (LaunchkeyMini.padMoments[p1] ? colorFXChangePressed : colorFXChange) : (fx2Enabled ? colorFXEnabled : off);
        var colorP2 = p2Armed ? (LaunchkeyMini.padMoments[p2] ? colorFXChangePressed : colorFXChange) : (fx3Enabled ? colorFXEnabled : off);

        midi.sendShortMsg(MIDI.NOTE_ON, LaunchkeyMini.getPadNote(p0), colorP0);
        midi.sendShortMsg(MIDI.NOTE_ON, LaunchkeyMini.getPadNote(p1), colorP1);
        midi.sendShortMsg(MIDI.NOTE_ON, LaunchkeyMini.getPadNote(p2), colorP2);
        midi.sendShortMsg(MIDI.NOTE_ON, LaunchkeyMini.getPadNote(p3), routedToCh1 ? colorUnitRouted : colorUnitUnrouted);

        midi.sendShortMsg(MIDI.NOTE_ON, LaunchkeyMini.getPadNote(p8),  LaunchkeyMini.padMoments[p8]  ? colorFXChangePressed : colorFXChange);
        midi.sendShortMsg(MIDI.NOTE_ON, LaunchkeyMini.getPadNote(p9),  LaunchkeyMini.padMoments[p9]  ? colorFXChangePressed : colorFXChange);
        midi.sendShortMsg(MIDI.NOTE_ON, LaunchkeyMini.getPadNote(p10), LaunchkeyMini.padMoments[p10] ? colorFXChangePressed : colorFXChange);
        midi.sendShortMsg(MIDI.NOTE_ON, LaunchkeyMini.getPadNote(p11), routedToCh2 ? colorUnitRouted : colorUnitUnrouted);
    }
};

/* =========================================================================
 * KEYBED (TRANSPOSITION, KEYBOARD MODE)
 * ========================================================================= */

/**
 * Transposes a specific deck to an absolute key, preserving track modality.
 * Supports absolute matching or intervals (tone play).
 */
LaunchkeyMini.transposeDeckToNote = function(deckNum, noteIndex, relative) {
    var group = "[Channel" + deckNum + "]";

    var currentKey = engine.getValue(group, "key");
    var isMinor = (currentKey >= 13 && currentKey <= 24);

    var baseNoteIndex = isMinor ? (currentKey - 13) : (currentKey - 1);

    var targetNoteIndex = noteIndex;

    if (relative) {
        var savedKeyVar = (deckNum === 1) ? "savedKeyCh1" : "savedKeyCh2";
        var originalKey = LaunchkeyMini[savedKeyVar];

        // If something is saved, go use that as reference
        // Better safe than sorry
        var originalNoteIndex = baseNoteIndex;
        if (originalKey !== null && originalKey !== undefined && originalKey !== -1) {
            originalNoteIndex = isMinor ? (originalKey - 13) : (originalKey - 1);
        }

        targetNoteIndex = (originalNoteIndex + noteIndex) % 12;
    }

    var targetKey = isMinor ? (targetNoteIndex + 13) : (targetNoteIndex + 1);
    engine.setValue(group, "key", targetKey);

    var modeStr = isMinor ? "Minor" : "Major";
    var modeType = relative ? "Relative Tone-Play" : "Absolute Utility Match";
    print("Deck " + deckNum + " (" + modeType + ") transposed to Note Index " + targetNoteIndex + " (" + modeStr + ")");
};

/**
 * Utility helper to force-trigger a cue scratch/attack event.
 * Uses a 0ms engine timer delay to bypass continuous execution caching.
 * Includes a safety gate to kill phantom audio race conditions.
 */
LaunchkeyMini.triggerCueAttack = function(chStr, deckNum) {
    engine.setValue(chStr, "cue_preview", 0);

    // Begin timer kinda like setTimeout, forces it to happen on next unit of time regardless
    engine.beginTimer(0, function() {
        var keysMap = (deckNum === 1) ? LaunchkeyMini.keysHeldCh1 : LaunchkeyMini.keysHeldCh2;

        // If nothing is playing, just release everything
        if (keysMap.indexOf(1) === -1) {
            engine.setValue(chStr, "cue_preview", 0);
            return;
        }

        // Otherwise, play the thing
        engine.setValue(chStr, "cue_preview", 1);
    }, true);
};

/**
 * Advanced Piano Matrix Routing Layer
 * Handles Note-On and Note-Off with active attack re-triggering
 */
LaunchkeyMini.handleKeyboardKeys = function(channel, control, value, status, group) {
    var isNoteOn = (status === MIDI.NOTE_ON);
    var noteNumber = control;

    if (isNoteOn) {
        if (noteNumber >= MIDI.KEYS_TRANSPOSE_CH1_START &&
            noteNumber <= MIDI.KEYS_TRANSPOSE_CH1_START + 11) {
            LaunchkeyMini.transposeDeckToNote(1, noteNumber - MIDI.KEYS_TRANSPOSE_CH1_START);
        }

        if (noteNumber >= MIDI.KEYS_TRANSPOSE_CH2_START &&
            noteNumber <= MIDI.KEYS_TRANSPOSE_CH2_START + 11) {
            LaunchkeyMini.transposeDeckToNote(2, noteNumber - MIDI.KEYS_TRANSPOSE_CH2_START);
        }
    }

    if (noteNumber >= MIDI.KEYS_MOMENT_CH1_START &&
        noteNumber <= MIDI.KEYS_MOMENT_CH1_START + 11) {

        var chStr = "[Channel1]";
        var lookupIndex = noteNumber - MIDI.KEYS_MOMENT_CH1_START;

        if (isNoteOn) {
            if (LaunchkeyMini.activeNoteIndexCh1 === -1) {
                LaunchkeyMini.savedKeyCh1 = engine.getValue(chStr, "key");
            }

            LaunchkeyMini.keysHeldCh1[lookupIndex] = 1;
            LaunchkeyMini.transposeDeckToNote(1, lookupIndex, true);
            LaunchkeyMini.activeNoteIndexCh1 = lookupIndex;

            LaunchkeyMini.triggerCueAttack(chStr, 1);
        }
        else {
            LaunchkeyMini.keysHeldCh1[lookupIndex] = 0;

            var nextNoteIndex = -1;
            for (var i = 11; i >= 0; i--) {
                if (LaunchkeyMini.keysHeldCh1[i] === 1) {
                    nextNoteIndex = i;
                    break;
                }
            }

            if (nextNoteIndex !== -1) {
                if (nextNoteIndex !== LaunchkeyMini.activeNoteIndexCh1) {
                    LaunchkeyMini.transposeDeckToNote(1, nextNoteIndex, true);
                    LaunchkeyMini.activeNoteIndexCh1 = nextNoteIndex;

                    LaunchkeyMini.triggerCueAttack(chStr, 1);
                }
            } else {
                engine.setValue(chStr, "cue_preview", 0);
                LaunchkeyMini.activeNoteIndexCh1 = -1;

                if (LaunchkeyMini.savedKeyCh1 !== null) {
                    engine.setValue(chStr, "key", LaunchkeyMini.savedKeyCh1);
                    LaunchkeyMini.savedKeyCh1 = null;
                }
            }
        }
    }

    else if (noteNumber >= MIDI.KEYS_MOMENT_CH2_START &&
        noteNumber <= MIDI.KEYS_MOMENT_CH2_START + 11) {

        var chStr = "[Channel2]";
        var lookupIndex = noteNumber - MIDI.KEYS_MOMENT_CH2_START; // Map to 0-11

        if (isNoteOn) {
            if (LaunchkeyMini.activeNoteIndexCh2 === -1) {
                LaunchkeyMini.savedKeyCh2 = engine.getValue(chStr, "key");
            }

            LaunchkeyMini.keysHeldCh2[lookupIndex] = 1;
            LaunchkeyMini.transposeDeckToNote(2, lookupIndex, true);
            LaunchkeyMini.activeNoteIndexCh2 = lookupIndex;

            LaunchkeyMini.triggerCueAttack(chStr, 2);
        } else {
            LaunchkeyMini.keysHeldCh2[lookupIndex] = 0;

            var nextNoteIndex = -1;
            for (var i = 11; i >= 0; i--) {
                if (LaunchkeyMini.keysHeldCh2[i] === 1) {
                    nextNoteIndex = i;
                    break;
                }
            }

            if (nextNoteIndex !== -1) {
                if (nextNoteIndex !== LaunchkeyMini.activeNoteIndexCh2) {
                    LaunchkeyMini.transposeDeckToNote(2, nextNoteIndex, true);
                    LaunchkeyMini.activeNoteIndexCh2 = nextNoteIndex;

                    LaunchkeyMini.triggerCueAttack(chStr, 2);
                }
            } else {
                engine.setValue(chStr, "cue_preview", 0);
                LaunchkeyMini.activeNoteIndexCh2 = -1;

                if (LaunchkeyMini.savedKeyCh2 !== null) {
                    engine.setValue(chStr, "key", LaunchkeyMini.savedKeyCh2);
                    LaunchkeyMini.savedKeyCh2 = null;
                }
            }
        }
    }
};

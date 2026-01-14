/**
 * Gesture Controller for Globe
 * Uses MediaPipe Hands for webcam-based gesture detection
 */

class GestureController {
    constructor(globeInstance) {
        this.globe = globeInstance;

        // MediaPipe instances
        this.hands = null;
        this.camera = null;

        // DOM elements
        this.videoElement = null;
        this.previewContainer = null;
        this.previewCanvas = null;
        this.previewCtx = null;
        this.gestureLabel = null;
        this.statusIndicator = null;

        // State
        this.isActive = false;
        this.isInitialized = false;

        // Hand tracking data
        this.currentHands = [];
        this.previousHandCount = 0;
        this.handHistory = [];           // For single-hand swipe
        this.twoHandDistanceHistory = []; // For two-hand zoom
        this.rightHandHistory = [];      // For dismiss swipe

        // Gesture state
        this.currentGesture = null;
        this.gestureCooldown = false;
        this.labelHideTimeout = null;

        // Thumbs up state
        this.thumbsUpCooldown = false;
        this.sidePanel = null;
        this.isPanelOpen = false;
        this.lockedProject = null;

        // Configuration
        this.config = {
            // Swipe detection (horizontal only)
            swipeVelocityThreshold: 0.015,

            // Two-hand zoom detection
            zoomDistanceThreshold: 0.02,

            // Thumbs up detection
            thumbsUpCooldownMs: 1000,

            // Dismiss swipe (fast swipe to close panel)
            dismissSwipeVelocityThreshold: 0.08,

            // Smoothing
            historyLength: 10,
            gestureCooldownMs: 150,

            // Rotation/zoom sensitivity
            swipeRotationSpeed: 0.008,
            zoomSpeed: 150,

            // Preview dimensions
            previewWidth: 320,
            previewHeight: 240
        };
    }

    async init() {
        console.log('GestureController: Initializing...');

        // Create toggle button, preview window, side panel, and gesture key (hidden initially)
        this.createToggleButton();
        this.createPreviewWindow();
        this.createSidePanel();
        this.createGestureKey();

        // Create hidden video element
        this.videoElement = document.createElement('video');
        this.videoElement.setAttribute('playsinline', '');
        this.videoElement.setAttribute('autoplay', '');
        this.videoElement.style.display = 'none';
        document.body.appendChild(this.videoElement);

        // Initialize MediaPipe Hands
        this.hands = new Hands({
            locateFile: (file) => {
                return `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}`;
            }
        });

        this.hands.setOptions({
            maxNumHands: 2,
            modelComplexity: 1,
            minDetectionConfidence: 0.7,
            minTrackingConfidence: 0.5
        });

        this.hands.onResults(this.onHandsResults.bind(this));

        this.isInitialized = true;
        console.log('GestureController: Initialized - click button to enable');
    }

    async startWebcam() {
        // Use MediaPipe Camera utility
        this.camera = new Camera(this.videoElement, {
            onFrame: async () => {
                if (this.hands && this.isActive) {
                    await this.hands.send({ image: this.videoElement });
                }
            },
            width: this.config.previewWidth,
            height: this.config.previewHeight
        });

        await this.camera.start();
        this.updateStatusIndicator(true);
    }

    stopWebcam() {
        if (this.camera) {
            this.camera.stop();
        }
        this.updateStatusIndicator(false);
    }

    createToggleButton() {
        // Create floating button to enable gesture control
        this.toggleButton = document.createElement('button');
        this.toggleButton.id = 'gesture-toggle';
        this.toggleButton.innerHTML = `
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M18 11V6a2 2 0 0 0-2-2a2 2 0 0 0-2 2v6"/>
                <path d="M14 10V4a2 2 0 0 0-2-2a2 2 0 0 0-2 2v8"/>
                <path d="M10 10.5V6a2 2 0 0 0-2-2a2 2 0 0 0-2 2v8"/>
                <path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15"/>
            </svg>
            <span>Enable Gestures</span>
        `;
        this.toggleButton.style.cssText = `
            position: fixed;
            bottom: 20px;
            right: 20px;
            display: flex;
            align-items: center;
            gap: 8px;
            padding: 12px 20px;
            background: rgba(0, 0, 0, 0.85);
            color: white;
            border: 2px solid rgba(255, 255, 255, 0.2);
            border-radius: 30px;
            font-family: -apple-system, BlinkMacSystemFont, sans-serif;
            font-size: 14px;
            font-weight: 500;
            cursor: pointer;
            z-index: 1000;
            transition: all 0.2s ease;
            box-shadow: 0 4px 20px rgba(0, 0, 0, 0.3);
        `;

        this.toggleButton.addEventListener('mouseenter', () => {
            this.toggleButton.style.background = 'rgba(0, 150, 255, 0.9)';
            this.toggleButton.style.borderColor = 'rgba(0, 150, 255, 0.5)';
        });

        this.toggleButton.addEventListener('mouseleave', () => {
            if (!this.isActive) {
                this.toggleButton.style.background = 'rgba(0, 0, 0, 0.85)';
                this.toggleButton.style.borderColor = 'rgba(255, 255, 255, 0.2)';
            }
        });

        this.toggleButton.addEventListener('click', () => this.toggleGestureControl());

        document.body.appendChild(this.toggleButton);
    }

    async toggleGestureControl() {
        if (this.isActive) {
            // Disable gesture control
            this.deactivate();
            this.stopWebcam();
            this.hidePreviewWindow();
            this.updateToggleButton(false);
        } else {
            // Enable gesture control
            this.updateToggleButton(true, 'Starting...');
            try {
                await this.startWebcam();
                this.showPreviewWindow();
                this.activate();
                this.updateToggleButton(true);
            } catch (error) {
                console.error('Failed to start webcam:', error);
                this.updateToggleButton(false);
                this.showError('Camera access denied');
            }
        }
    }

    updateToggleButton(active, text = null) {
        if (!this.toggleButton) return;

        if (active) {
            this.toggleButton.innerHTML = `
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M18 11V6a2 2 0 0 0-2-2a2 2 0 0 0-2 2v6"/>
                    <path d="M14 10V4a2 2 0 0 0-2-2a2 2 0 0 0-2 2v8"/>
                    <path d="M10 10.5V6a2 2 0 0 0-2-2a2 2 0 0 0-2 2v8"/>
                    <path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15"/>
                </svg>
                <span>${text || 'Disable Gestures'}</span>
            `;
            this.toggleButton.style.background = 'rgba(0, 150, 255, 0.9)';
            this.toggleButton.style.borderColor = 'rgba(0, 150, 255, 0.5)';
        } else {
            this.toggleButton.innerHTML = `
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M18 11V6a2 2 0 0 0-2-2a2 2 0 0 0-2 2v6"/>
                    <path d="M14 10V4a2 2 0 0 0-2-2a2 2 0 0 0-2 2v8"/>
                    <path d="M10 10.5V6a2 2 0 0 0-2-2a2 2 0 0 0-2 2v8"/>
                    <path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15"/>
                </svg>
                <span>${text || 'Enable Gestures'}</span>
            `;
            this.toggleButton.style.background = 'rgba(0, 0, 0, 0.85)';
            this.toggleButton.style.borderColor = 'rgba(255, 255, 255, 0.2)';
        }
    }

    showPreviewWindow() {
        if (this.previewContainer) {
            this.previewContainer.style.display = 'block';
        }
    }

    hidePreviewWindow() {
        if (this.previewContainer) {
            this.previewContainer.style.display = 'none';
        }
    }

    createPreviewWindow() {
        // Container (hidden by default)
        this.previewContainer = document.createElement('div');
        this.previewContainer.id = 'gesture-preview';
        this.previewContainer.style.cssText = `
            position: fixed;
            bottom: 70px;
            right: 20px;
            width: ${this.config.previewWidth}px;
            height: ${this.config.previewHeight}px;
            background: rgba(0, 0, 0, 0.85);
            border-radius: 12px;
            overflow: hidden;
            z-index: 999;
            box-shadow: 0 4px 20px rgba(0, 0, 0, 0.5);
            border: 2px solid rgba(255, 255, 255, 0.15);
            display: none;
        `;

        // Canvas for preview (video + skeleton overlay)
        this.previewCanvas = document.createElement('canvas');
        this.previewCanvas.width = this.config.previewWidth;
        this.previewCanvas.height = this.config.previewHeight;
        this.previewCanvas.style.cssText = `
            position: absolute;
            top: 0;
            left: 0;
            width: 100%;
            height: 100%;
            transform: scaleX(-1);
        `;
        this.previewCtx = this.previewCanvas.getContext('2d');

        // Gesture label
        this.gestureLabel = document.createElement('div');
        this.gestureLabel.id = 'gesture-label';
        this.gestureLabel.style.cssText = `
            position: absolute;
            bottom: 12px;
            left: 50%;
            transform: translateX(-50%);
            background: rgba(0, 200, 100, 0.9);
            color: white;
            padding: 8px 18px;
            border-radius: 20px;
            font-family: -apple-system, BlinkMacSystemFont, sans-serif;
            font-size: 13px;
            font-weight: 600;
            text-transform: uppercase;
            letter-spacing: 1px;
            opacity: 0;
            transition: opacity 0.15s ease;
            pointer-events: none;
        `;

        // Status indicator
        this.statusIndicator = document.createElement('div');
        this.statusIndicator.style.cssText = `
            position: absolute;
            top: 12px;
            right: 12px;
            width: 10px;
            height: 10px;
            background: #888;
            border-radius: 50%;
            transition: background 0.3s ease, box-shadow 0.3s ease;
        `;

        // Title
        const title = document.createElement('div');
        title.textContent = 'Gesture Control';
        title.style.cssText = `
            position: absolute;
            top: 10px;
            left: 12px;
            color: rgba(255, 255, 255, 0.7);
            font-family: -apple-system, BlinkMacSystemFont, sans-serif;
            font-size: 11px;
            font-weight: 500;
            text-transform: uppercase;
            letter-spacing: 0.5px;
        `;

        // Assemble
        this.previewContainer.appendChild(this.previewCanvas);
        this.previewContainer.appendChild(this.gestureLabel);
        this.previewContainer.appendChild(this.statusIndicator);
        this.previewContainer.appendChild(title);
        document.body.appendChild(this.previewContainer);
    }

    updateStatusIndicator(active) {
        if (this.statusIndicator) {
            if (active) {
                this.statusIndicator.style.background = '#00ff00';
                this.statusIndicator.style.boxShadow = '0 0 8px #00ff00';
            } else {
                this.statusIndicator.style.background = '#888';
                this.statusIndicator.style.boxShadow = 'none';
            }
        }
    }

    showError(message) {
        if (this.gestureLabel) {
            this.gestureLabel.textContent = message;
            this.gestureLabel.style.background = 'rgba(255, 50, 50, 0.9)';
            this.gestureLabel.style.opacity = '1';
        }
        this.updateStatusIndicator(false);
    }

    onHandsResults(results) {
        // Store current hands
        this.currentHands = results.multiHandLandmarks || [];

        // Process hands
        const hands = this.currentHands.map((landmarks, idx) => ({
            landmarks: landmarks,
            handedness: results.multiHandedness?.[idx]?.label || 'Unknown'
        }));

        const currentHandCount = hands.length;

        // Reset all history when hand count changes
        if (currentHandCount !== this.previousHandCount) {
            this.handHistory = [];
            this.twoHandDistanceHistory = [];
            this.previousHandCount = currentHandCount;
        }

        // Detect and apply gestures
        if (this.isActive && hands.length > 0) {
            // If panel is open, check for dismiss swipe first
            if (this.isPanelOpen && this.detectDismissSwipe(hands)) {
                this.hideProjectPanel();
                this.updateGestureLabel({ type: 'dismiss', direction: 'closed' });
            }
            // Check for thumbs up gesture (right hand only)
            else if (this.detectThumbsUp(hands)) {
                // Get the currently centered project from globe
                const project = this.globe?.getMostCenteredVisibleProject();
                if (project) {
                    this.showProjectPanel(project);
                }
            } else {
                // Regular gesture detection
                const gesture = this.detectGestures(hands);
                if (gesture) {
                    this.applyGesture(gesture);
                }
            }
        }

        // Draw preview
        this.drawPreview(hands);
    }

    detectGestures(hands) {
        if (this.gestureCooldown) {
            return null;
        }

        let gesture = null;

        if (hands.length === 1) {
            // Single hand: swipe for rotation (longitude + latitude)
            this.addToHandHistory(hands[0]);
            gesture = this.detectSwipe();
        } else if (hands.length === 2) {
            // Two hands: zoom by distance between hands
            gesture = this.detectTwoHandZoom(hands);
        }

        if (gesture) {
            this.currentGesture = gesture;
            this.startGestureCooldown();
        } else {
            this.currentGesture = null;
        }

        return gesture;
    }

    calculateHandCenter(landmarks) {
        // Use wrist (0) and middle finger MCP (9) for stable center
        const wrist = landmarks[0];
        const middleMCP = landmarks[9];

        return {
            x: (wrist.x + middleMCP.x) / 2,
            y: (wrist.y + middleMCP.y) / 2
        };
    }

    // Add position to hand history for swipe detection
    addToHandHistory(handData) {
        this.handHistory.push({
            center: this.calculateHandCenter(handData.landmarks),
            timestamp: performance.now()
        });

        // Keep only recent frames
        if (this.handHistory.length > this.config.historyLength) {
            this.handHistory.shift();
        }
    }

    smoothPosition(historySlice) {
        if (!historySlice || historySlice.length === 0) return null;

        const sum = historySlice.reduce((acc, item) => ({
            x: acc.x + item.center.x,
            y: acc.y + item.center.y
        }), { x: 0, y: 0 });

        return {
            x: sum.x / historySlice.length,
            y: sum.y / historySlice.length
        };
    }

    // Detect swipe for rotation (horizontal = longitude, vertical = latitude)
    detectSwipe() {
        if (this.handHistory.length < 4) {
            return null;
        }

        // Get smoothed positions
        const smoothedCurrent = this.smoothPosition(this.handHistory.slice(-3));
        const smoothedPrevious = this.smoothPosition(this.handHistory.slice(-6, -3));

        if (!smoothedPrevious || !smoothedCurrent) return null;

        // Calculate velocity in both directions
        const velocityX = smoothedCurrent.x - smoothedPrevious.x;
        const velocityY = smoothedCurrent.y - smoothedPrevious.y;
        const absVelocityX = Math.abs(velocityX);
        const absVelocityY = Math.abs(velocityY);

        // Check if either direction exceeds threshold
        if (absVelocityX < this.config.swipeVelocityThreshold &&
            absVelocityY < this.config.swipeVelocityThreshold) {
            return null;
        }

        // Determine dominant direction
        let direction;
        let magnitude;

        if (absVelocityX > absVelocityY) {
            // Horizontal swipe (video is mirrored, so invert direction)
            direction = velocityX > 0 ? 'left' : 'right';
            magnitude = absVelocityX;
        } else {
            // Vertical swipe
            direction = velocityY > 0 ? 'down' : 'up';
            magnitude = absVelocityY;
        }

        return {
            type: 'swipe',
            direction: direction,
            magnitude: magnitude
        };
    }

    average(arr) {
        if (!arr || arr.length === 0) return null;
        return arr.reduce((a, b) => a + b, 0) / arr.length;
    }

    // Detect two-hand zoom gesture (hands moving apart or together)
    detectTwoHandZoom(hands) {
        if (hands.length !== 2) {
            return null;
        }

        // Calculate distance between hand centers
        const center1 = this.calculateHandCenter(hands[0].landmarks);
        const center2 = this.calculateHandCenter(hands[1].landmarks);

        const currentDistance = Math.sqrt(
            (center2.x - center1.x) ** 2 +
            (center2.y - center1.y) ** 2
        );

        // Add to history
        this.twoHandDistanceHistory.push({
            distance: currentDistance,
            timestamp: performance.now()
        });

        if (this.twoHandDistanceHistory.length > this.config.historyLength) {
            this.twoHandDistanceHistory.shift();
        }

        // Need enough history
        if (this.twoHandDistanceHistory.length < 4) {
            return null;
        }

        // Compare recent vs older distances
        const recentDistances = this.twoHandDistanceHistory.slice(-3).map(h => h.distance);
        const olderDistances = this.twoHandDistanceHistory.slice(-6, -3).map(h => h.distance);

        if (olderDistances.length === 0) {
            return null;
        }

        const recentAvg = this.average(recentDistances);
        const olderAvg = this.average(olderDistances);

        const distanceChange = recentAvg - olderAvg;

        // Check threshold
        if (Math.abs(distanceChange) < this.config.zoomDistanceThreshold) {
            return null;
        }

        // Hands moving apart = zoom in, hands moving together = zoom out
        return {
            type: 'zoom',
            direction: distanceChange > 0 ? 'in' : 'out',
            magnitude: Math.abs(distanceChange)
        };
    }

    // Check if hand is making a thumbs up gesture
    isThumbsUp(landmarks) {
        // Thumbs up: thumb extended upward, other fingers curled
        // Landmark indices:
        // 0: wrist, 4: thumb tip, 8: index tip, 12: middle tip, 16: ring tip, 20: pinky tip
        // 2: thumb IP, 5: index MCP, 9: middle MCP, 13: ring MCP, 17: pinky MCP

        const thumbTip = landmarks[4];
        const thumbIP = landmarks[3];
        const thumbMCP = landmarks[2];
        const indexTip = landmarks[8];
        const indexMCP = landmarks[5];
        const middleTip = landmarks[12];
        const middleMCP = landmarks[9];
        const ringTip = landmarks[16];
        const ringMCP = landmarks[13];
        const pinkyTip = landmarks[20];
        const pinkyMCP = landmarks[17];
        const wrist = landmarks[0];

        // Thumb should be extended upward (thumb tip higher than thumb base)
        // In MediaPipe, y increases downward, so thumb tip y should be less than base
        const thumbExtended = thumbTip.y < thumbMCP.y - 0.05;

        // Other fingers should be curled (fingertips below their MCP joints)
        const indexCurled = indexTip.y > indexMCP.y;
        const middleCurled = middleTip.y > middleMCP.y;
        const ringCurled = ringTip.y > ringMCP.y;
        const pinkyCurled = pinkyTip.y > pinkyMCP.y;

        // Thumb should be roughly vertical (not too horizontal)
        const thumbVertical = Math.abs(thumbTip.x - thumbMCP.x) < 0.15;

        return thumbExtended && thumbVertical && indexCurled && middleCurled && ringCurled && pinkyCurled;
    }

    // Detect thumbs up on right hand (MediaPipe "Left" due to mirror)
    detectThumbsUp(hands) {
        if (this.thumbsUpCooldown) return false;

        // Find right hand (MediaPipe labels it "Left" due to mirroring)
        const rightHand = hands.find(h => h.handedness === 'Left');
        if (!rightHand) return false;

        if (this.isThumbsUp(rightHand.landmarks)) {
            this.thumbsUpCooldown = true;
            setTimeout(() => {
                this.thumbsUpCooldown = false;
            }, this.config.thumbsUpCooldownMs);
            return true;
        }

        return false;
    }

    // Track right hand position for dismiss gesture
    addToRightHandHistory(handData) {
        this.rightHandHistory.push({
            center: this.calculateHandCenter(handData.landmarks),
            timestamp: performance.now()
        });

        if (this.rightHandHistory.length > this.config.historyLength) {
            this.rightHandHistory.shift();
        }
    }

    // Detect fast swipe on right hand to dismiss panel
    detectDismissSwipe(hands) {
        // Find right hand (MediaPipe labels it "Left" due to mirroring)
        const rightHand = hands.find(h => h.handedness === 'Left');
        if (!rightHand) {
            this.rightHandHistory = [];
            return false;
        }

        this.addToRightHandHistory(rightHand);

        if (this.rightHandHistory.length < 4) {
            return false;
        }

        // Get smoothed positions
        const smoothedCurrent = this.smoothPosition(this.rightHandHistory.slice(-3));
        const smoothedPrevious = this.smoothPosition(this.rightHandHistory.slice(-6, -3));

        if (!smoothedPrevious || !smoothedCurrent) return false;

        // Calculate horizontal velocity
        const velocityX = Math.abs(smoothedCurrent.x - smoothedPrevious.x);

        // Check for fast swipe (much faster than regular swipe threshold)
        if (velocityX > this.config.dismissSwipeVelocityThreshold) {
            this.rightHandHistory = []; // Reset history after detection
            return true;
        }

        return false;
    }

    // Create side panel for project info
    createSidePanel() {
        this.sidePanel = document.createElement('div');
        this.sidePanel.id = 'project-side-panel';
        this.sidePanel.style.cssText = `
            position: fixed;
            top: 0;
            left: -400px;
            width: 380px;
            height: 100vh;
            background: linear-gradient(135deg, rgba(20, 25, 35, 0.98) 0%, rgba(30, 35, 50, 0.98) 100%);
            color: white;
            z-index: 1001;
            transition: left 0.3s ease;
            box-shadow: 4px 0 30px rgba(0, 0, 0, 0.5);
            overflow-y: auto;
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
        `;

        // Close button
        const closeBtn = document.createElement('button');
        closeBtn.innerHTML = '&times;';
        closeBtn.style.cssText = `
            position: absolute;
            top: 15px;
            right: 15px;
            background: none;
            border: none;
            color: rgba(255, 255, 255, 0.7);
            font-size: 28px;
            cursor: pointer;
            width: 40px;
            height: 40px;
            display: flex;
            align-items: center;
            justify-content: center;
            border-radius: 50%;
            transition: all 0.2s ease;
        `;
        closeBtn.addEventListener('mouseenter', () => {
            closeBtn.style.background = 'rgba(255, 255, 255, 0.1)';
            closeBtn.style.color = 'white';
        });
        closeBtn.addEventListener('mouseleave', () => {
            closeBtn.style.background = 'none';
            closeBtn.style.color = 'rgba(255, 255, 255, 0.7)';
        });
        closeBtn.addEventListener('click', () => this.hideProjectPanel());

        // Content container
        this.panelContent = document.createElement('div');
        this.panelContent.style.cssText = `
            padding: 30px;
            padding-top: 60px;
        `;

        this.sidePanel.appendChild(closeBtn);
        this.sidePanel.appendChild(this.panelContent);
        document.body.appendChild(this.sidePanel);
    }

    // Create gesture key legend at bottom of page
    createGestureKey() {
        this.gestureKey = document.createElement('div');
        this.gestureKey.id = 'gesture-key';
        this.gestureKey.style.cssText = `
            position: fixed;
            bottom: 20px;
            left: 50%;
            transform: translateX(-50%);
            display: none;
            align-items: center;
            gap: 24px;
            padding: 12px 24px;
            background: rgba(0, 0, 0, 0.75);
            border-radius: 30px;
            font-family: -apple-system, BlinkMacSystemFont, sans-serif;
            font-size: 11px;
            color: rgba(255, 255, 255, 0.8);
            z-index: 998;
            backdrop-filter: blur(10px);
            border: 1px solid rgba(255, 255, 255, 0.1);
        `;

        const gestures = [
            {
                icon: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
                    <path d="M18 11V6a2 2 0 0 0-2-2 2 2 0 0 0-2 2v5"/>
                    <path d="M14 10V4a2 2 0 0 0-2-2 2 2 0 0 0-2 2v8"/>
                    <path d="M10 9.5V6a2 2 0 0 0-2-2 2 2 0 0 0-2 2v8"/>
                    <path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15"/>
                </svg>`,
                label: 'Swipe to rotate'
            },
            {
                icon: `<svg width="28" height="20" viewBox="0 0 36 24" fill="none" stroke="currentColor" stroke-width="1.2">
                    <!-- Left hand -->
                    <path d="M7 14V9a1.5 1.5 0 0 1 3 0v5"/>
                    <path d="M10 11V7a1.5 1.5 0 0 1 3 0v6"/>
                    <path d="M13 11V8a1.5 1.5 0 0 1 3 0v6"/>
                    <path d="M4 12V9a1.5 1.5 0 0 1 3 0v7a5 5 0 0 0 5 5h2"/>
                    <!-- Right hand -->
                    <path d="M29 14V9a1.5 1.5 0 0 0-3 0v5"/>
                    <path d="M26 11V7a1.5 1.5 0 0 0-3 0v6"/>
                    <path d="M23 11V8a1.5 1.5 0 0 0-3 0v6"/>
                    <path d="M32 12V9a1.5 1.5 0 0 0-3 0v7a5 5 0 0 1-5 5h-2"/>
                    <!-- Arrows -->
                    <path d="M2 12l2-2m0 0l2 2m-2-2v0" stroke-linecap="round" stroke-linejoin="round"/>
                    <path d="M34 12l-2-2m0 0l-2 2m2-2v0" stroke-linecap="round" stroke-linejoin="round"/>
                </svg>`,
                label: 'Two hands to zoom'
            },
            {
                icon: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
                    <path d="M14 9V5a2 2 0 0 0-2-2 2 2 0 0 0-2 2v10"/>
                    <path d="M10 14v2a2 2 0 0 0 2 2 2 2 0 0 0 2-2v-2"/>
                    <path d="M18 11a2 2 0 1 1 0-4 2 2 0 0 1 2 2v4a6 6 0 0 1-6 6H8"/>
                    <path d="M7 3v4"/>
                    <path d="M5 5h4"/>
                </svg>`,
                label: 'Thumbs up to select'
            },
            {
                icon: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
                    <path d="M18 11V6a2 2 0 0 0-2-2 2 2 0 0 0-2 2v5"/>
                    <path d="M14 10V4a2 2 0 0 0-2-2 2 2 0 0 0-2 2v8"/>
                    <path d="M10 9.5V6a2 2 0 0 0-2-2 2 2 0 0 0-2 2v8"/>
                    <path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-4"/>
                    <path d="M6 17l-4 0"/>
                    <path d="M6 14l-3 3 3 3"/>
                </svg>`,
                label: 'Fast swipe to close'
            }
        ];

        gestures.forEach(gesture => {
            const item = document.createElement('div');
            item.style.cssText = `
                display: flex;
                align-items: center;
                gap: 8px;
            `;
            item.innerHTML = `
                <span style="display: flex; align-items: center; color: rgba(255,255,255,0.6);">${gesture.icon}</span>
                <span>${gesture.label}</span>
            `;
            this.gestureKey.appendChild(item);
        });

        document.body.appendChild(this.gestureKey);
    }

    // Show gesture key
    showGestureKey() {
        if (this.gestureKey) {
            this.gestureKey.style.display = 'flex';
        }
    }

    // Hide gesture key
    hideGestureKey() {
        if (this.gestureKey) {
            this.gestureKey.style.display = 'none';
        }
    }

    // Format pathway name for display
    formatPathwayName(pathway) {
        if (!pathway) return 'Unknown';
        return pathway
            .split('_')
            .map(word => word.charAt(0).toUpperCase() + word.slice(1))
            .join(' ');
    }

    // Get pathway color
    getPathwayColor(pathway) {
        const colors = {
            'biomass_carbon_removal_and_storage': '#F7C954',
            'enhanced_weathering': '#D376DD',
            'direct_air_capture': '#D2675C',
            'marine': '#6C9ADA',
            'reforestation': '#6EC45F'
        };
        return colors[pathway] || '#A3CA9C';
    }

    // Show project panel with data
    showProjectPanel(project) {
        if (!project || !this.sidePanel) return;

        this.lockedProject = project;
        this.isPanelOpen = true;

        const pathwayColor = this.getPathwayColor(project.pathway);

        this.panelContent.innerHTML = `
            <div style="margin-bottom: 25px;">
                <span style="
                    display: inline-block;
                    background: ${pathwayColor};
                    color: #000;
                    padding: 6px 14px;
                    border-radius: 20px;
                    font-size: 11px;
                    font-weight: 600;
                    text-transform: uppercase;
                    letter-spacing: 1px;
                ">${this.formatPathwayName(project.pathway)}</span>
            </div>

            <h2 style="
                font-size: 26px;
                font-weight: 700;
                margin-bottom: 12px;
                line-height: 1.3;
                color: #fff;
            ">${project.projectName || 'Unknown Project'}</h2>

            <p style="
                font-size: 16px;
                color: rgba(255, 255, 255, 0.7);
                margin-bottom: 30px;
            ">by <span style="color: ${pathwayColor}; font-weight: 500;">${project.supplierName || 'Unknown Supplier'}</span></p>

            <div style="
                background: rgba(255, 255, 255, 0.05);
                border-radius: 12px;
                padding: 20px;
                margin-bottom: 20px;
            ">
                <h3 style="
                    font-size: 12px;
                    text-transform: uppercase;
                    letter-spacing: 1px;
                    color: rgba(255, 255, 255, 0.5);
                    margin-bottom: 15px;
                ">Location</h3>
                <div style="display: flex; gap: 30px;">
                    <div>
                        <div style="font-size: 13px; color: rgba(255, 255, 255, 0.5); margin-bottom: 4px;">Latitude</div>
                        <div style="font-size: 18px; font-weight: 500;">${project.lat?.toFixed(4) || 'N/A'}</div>
                    </div>
                    <div>
                        <div style="font-size: 13px; color: rgba(255, 255, 255, 0.5); margin-bottom: 4px;">Longitude</div>
                        <div style="font-size: 18px; font-weight: 500;">${project.lon?.toFixed(4) || 'N/A'}</div>
                    </div>
                </div>
            </div>

            <div style="
                background: rgba(255, 255, 255, 0.05);
                border-radius: 12px;
                padding: 20px;
            ">
                <h3 style="
                    font-size: 12px;
                    text-transform: uppercase;
                    letter-spacing: 1px;
                    color: rgba(255, 255, 255, 0.5);
                    margin-bottom: 15px;
                ">Carbon Removal Pathway</h3>
                <div style="
                    display: flex;
                    align-items: center;
                    gap: 12px;
                ">
                    <div style="
                        width: 12px;
                        height: 12px;
                        border-radius: 50%;
                        background: ${pathwayColor};
                    "></div>
                    <div style="font-size: 16px; font-weight: 500;">${this.formatPathwayName(project.pathway)}</div>
                </div>
            </div>

            <div style="
                margin-top: 30px;
                padding-top: 20px;
                border-top: 1px solid rgba(255, 255, 255, 0.1);
                font-size: 12px;
                color: rgba(255, 255, 255, 0.4);
            ">
                <p>Show thumbs up gesture to select a project</p>
            </div>
        `;

        // Slide panel in
        this.sidePanel.style.left = '0px';

        // Update gesture label
        this.updateGestureLabel({ type: 'thumbsup', direction: 'selected' });
    }

    // Hide project panel
    hideProjectPanel() {
        if (!this.sidePanel) return;

        this.isPanelOpen = false;
        this.lockedProject = null;
        this.sidePanel.style.left = '-400px';
    }

    startGestureCooldown() {
        this.gestureCooldown = true;
        setTimeout(() => {
            this.gestureCooldown = false;
        }, this.config.gestureCooldownMs);
    }

    applyGesture(gesture) {
        if (!this.globe) return;

        if (gesture.type === 'swipe') {
            // Rotation (longitude and latitude with same sensitivity)
            const rotationAmount = gesture.magnitude * this.config.swipeRotationSpeed * 100;

            if (gesture.direction === 'left') {
                this.globe.applyGestureRotation(-rotationAmount, 0);
            } else if (gesture.direction === 'right') {
                this.globe.applyGestureRotation(rotationAmount, 0);
            } else if (gesture.direction === 'up') {
                this.globe.applyGestureRotation(0, -rotationAmount);
            } else if (gesture.direction === 'down') {
                this.globe.applyGestureRotation(0, rotationAmount);
            }
        } else if (gesture.type === 'zoom') {
            const zoomDelta = gesture.magnitude * this.config.zoomSpeed * 10;

            if (gesture.direction === 'in') {
                this.globe.applyGestureZoom(zoomDelta);
            } else {
                this.globe.applyGestureZoom(-zoomDelta);
            }
        }

        // Update label
        this.updateGestureLabel(gesture);
    }

    drawPreview(hands) {
        const ctx = this.previewCtx;
        const canvas = this.previewCanvas;

        // Clear
        ctx.clearRect(0, 0, canvas.width, canvas.height);

        // Draw video frame
        if (this.videoElement && this.videoElement.readyState >= 2) {
            ctx.drawImage(this.videoElement, 0, 0, canvas.width, canvas.height);
        }

        // Semi-transparent overlay for better skeleton visibility
        ctx.fillStyle = 'rgba(0, 0, 0, 0.2)';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        // Determine mode based on hand count
        const mode = hands.length === 1 ? 'ROTATE' : (hands.length === 2 ? 'ZOOM' : null);
        const color = hands.length === 1 ? '#0096FF' : '#00FF88';  // Blue for rotate, Green for zoom

        // Draw each hand
        hands.forEach((hand) => {
            this.drawHandSkeleton(hand.landmarks, color);
        });

        // Draw mode indicator at top center (flip context to counter the CSS mirror)
        if (mode) {
            ctx.save();
            // Counter the CSS scaleX(-1) by flipping the canvas context
            ctx.translate(canvas.width, 0);
            ctx.scale(-1, 1);

            ctx.font = 'bold 14px -apple-system, sans-serif';
            ctx.textAlign = 'center';
            const modeText = hands.length === 1 ? '1 HAND: ROTATE' : '2 HANDS: ZOOM';
            const textMetrics = ctx.measureText(modeText);
            const padding = 8;

            ctx.fillStyle = color;
            ctx.fillRect(
                canvas.width / 2 - textMetrics.width / 2 - padding,
                30,
                textMetrics.width + padding * 2,
                22
            );

            ctx.fillStyle = '#000';
            ctx.fillText(modeText, canvas.width / 2, 46);

            ctx.restore();
        }
    }

    drawHandSkeleton(landmarks, color) {
        const ctx = this.previewCtx;
        const canvas = this.previewCanvas;

        // MediaPipe hand connections
        const connections = [
            // Thumb
            [0, 1], [1, 2], [2, 3], [3, 4],
            // Index finger
            [0, 5], [5, 6], [6, 7], [7, 8],
            // Middle finger
            [0, 9], [9, 10], [10, 11], [11, 12],
            // Ring finger
            [0, 13], [13, 14], [14, 15], [15, 16],
            // Pinky
            [0, 17], [17, 18], [18, 19], [19, 20],
            // Palm
            [5, 9], [9, 13], [13, 17]
        ];

        // Draw connections
        ctx.strokeStyle = color;
        ctx.lineWidth = 2;
        ctx.lineCap = 'round';

        connections.forEach(([i, j]) => {
            const start = landmarks[i];
            const end = landmarks[j];

            ctx.beginPath();
            ctx.moveTo(start.x * canvas.width, start.y * canvas.height);
            ctx.lineTo(end.x * canvas.width, end.y * canvas.height);
            ctx.stroke();
        });

        // Draw landmarks
        landmarks.forEach((landmark, idx) => {
            const x = landmark.x * canvas.width;
            const y = landmark.y * canvas.height;

            // Larger points for fingertips
            const isFingertip = [4, 8, 12, 16, 20].includes(idx);
            const radius = isFingertip ? 5 : 3;

            ctx.beginPath();
            ctx.arc(x, y, radius, 0, Math.PI * 2);
            ctx.fillStyle = isFingertip ? '#FFFFFF' : color;
            ctx.fill();

            if (isFingertip) {
                ctx.strokeStyle = color;
                ctx.lineWidth = 2;
                ctx.stroke();
            }
        });
    }

    updateGestureLabel(gesture) {
        if (!this.gestureLabel) return;

        let labelText = '';
        let bgColor = '';

        if (gesture.type === 'swipe') {
            labelText = `Swipe ${gesture.direction.toUpperCase()}`;
            bgColor = 'rgba(0, 150, 255, 0.9)';
        } else if (gesture.type === 'zoom') {
            labelText = `Zoom ${gesture.direction.toUpperCase()}`;
            bgColor = gesture.direction === 'in'
                ? 'rgba(0, 200, 100, 0.9)'
                : 'rgba(255, 100, 50, 0.9)';
        } else if (gesture.type === 'thumbsup') {
            labelText = 'PROJECT SELECTED';
            bgColor = 'rgba(255, 200, 50, 0.9)';
        } else if (gesture.type === 'dismiss') {
            labelText = 'PANEL DISMISSED';
            bgColor = 'rgba(150, 100, 200, 0.9)';
        }

        this.gestureLabel.textContent = labelText;
        this.gestureLabel.style.background = bgColor;
        this.gestureLabel.style.opacity = '1';

        // Auto-hide
        clearTimeout(this.labelHideTimeout);
        this.labelHideTimeout = setTimeout(() => {
            this.gestureLabel.style.opacity = '0';
        }, 600);
    }

    activate() {
        this.isActive = true;
        if (this.globe) {
            this.globe.setMouseInteractionEnabled(false);
            this.globe.rotationEnabled = false;
        }
        this.showGestureKey();
        console.log('GestureController: Activated');
    }

    deactivate() {
        this.isActive = false;
        if (this.globe) {
            this.globe.setMouseInteractionEnabled(true);
            this.globe.rotationEnabled = true;
        }
        this.hideGestureKey();
        this.hideProjectPanel();
        console.log('GestureController: Deactivated');
    }

    dispose() {
        this.deactivate();
        this.stopWebcam();
        if (this.toggleButton && this.toggleButton.parentNode) {
            this.toggleButton.parentNode.removeChild(this.toggleButton);
        }
        if (this.previewContainer && this.previewContainer.parentNode) {
            this.previewContainer.parentNode.removeChild(this.previewContainer);
        }
        if (this.videoElement && this.videoElement.parentNode) {
            this.videoElement.parentNode.removeChild(this.videoElement);
        }
    }
}

// Auto-initialize when DOM is ready
document.addEventListener('DOMContentLoaded', () => {
    // Wait for globe to initialize
    setTimeout(() => {
        if (window.globe) {
            const gestureController = new GestureController(window.globe);
            gestureController.init();
            window.gestureController = gestureController;
        } else {
            console.error('GestureController: Globe instance not found');
        }
    }, 1000);
});

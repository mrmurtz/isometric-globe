/**
 * Interactive 3D Globe
 * Inspired by Stripe's globe implementation
 * https://stripe.com/blog/globe
 */

class Globe {
    constructor() {
        console.log('🚀 Globe constructor');
        this.scene = null;
        this.camera = null;
        this.renderer = null;
        this.globeContainer = null;
        this.globeMesh = null;
        this.globeEl = null;

        // Mouse/touch interaction state (matching globe-main.html logic)
        this.isDragging = false;
        this.previousMousePosition = { x: 0, y: 0 };
        this.globeRotation = { x: 0.3, y: 0 }; // make these values 0 to start with centered camera angle
        this.mouseRotationSpeed = 0.01; // Keep this separate from auto-rotation
        this.rotationEnabled = true; // Flag to control auto-rotation
        
        this.init();
    }
    
    init() {
        // Get DOM elements
        this.globeEl = document.getElementById('globe-container');
        const canvas = document.getElementById('globe-canvas');
        
        // Create scene
        this.scene = new THREE.Scene();
        
        // Create camera
        // Adjust camera to fit the larger globe (radius 600)
        this.camera = new THREE.PerspectiveCamera(
            45,
            window.innerWidth / window.innerHeight,
            1,
            2000
        );
        // Position camera further back to see the entire globe (radius 600)
        this.camera.position.z = 2000;
        
        // Create renderer (antialiasing disabled for performance, as per Stripe's blog)
        this.renderer = new THREE.WebGLRenderer({
            canvas: canvas,
            antialias: false, // Disabled for better performance
            alpha: true
        });
        this.renderer.setSize(window.innerWidth, window.innerHeight);
        this.renderer.setPixelRatio(window.devicePixelRatio);
        
        // Store reference to canvas for interaction
        this.canvas = this.renderer.domElement;
        
        // Create globe container group
        this.globeContainer = new THREE.Group();
        this.scene.add(this.globeContainer);

        // Apply initial rotation to show more of northern pole
        this.globeContainer.rotation.x = this.globeRotation.x;
        this.globeContainer.rotation.y = this.globeRotation.y;
        
        
        // Globe radius (matching Stripe's implementation)
        this.globeRadius = 600;
        
        // Bullseye configuration
        // Scale sizes proportionally to globe radius (600 vs 11 in globe-main.html)
        // Scale factor: 600 / 11 ≈ 54.5
        const scaleFactor = this.globeRadius / 11;
        this.bullseyeConfig = {
            bullseyeSize: 0.10 * scaleFactor,      // Size of bullseye center (scaled)
            bullseyeRingSize: 0.24 * scaleFactor,    // Size of bullseye outer ring (scaled)
        };
        
        // Store permanent bullseyes
        this.permanentBullseyes = [];
        
        // Raycaster for hover detection
        this.raycaster = new THREE.Raycaster();
        this.mouse = new THREE.Vector2();
        this.hoveredBullseye = null;
        
        // Create tooltip elements
        this.createTooltip();
        this.createAutoTooltip();

        // Create globe sphere
        this.createGlobe();
        
        // Initialize specified endpoints
        this.initializeSpecifiedEndpoints();
        
        // Add lighting
        this.setupLighting();
        
        // Setup mouse/touch interaction handlers
        this.setupInteraction();
        
        // Handle window resize
        window.addEventListener('resize', this.handleResize.bind(this));
        
        // Start animation loop
        this.animate();

        // Initial subtle rotation
        this.startIdleRotation();
    }
    
    // Helper function to get image data from loaded image
    getImageData(image) {
        const canvas = document.createElement('canvas');
        canvas.width = image.width;
        canvas.height = image.height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(image, 0, 0);
        return ctx.getImageData(0, 0, image.width, image.height);
    }
    
    // Convert 3D point to UV coordinates (latitude/longitude mapping)
    // For equirectangular projection (standard world map)
    pointToUV(point) {
        // Normalize the point to get direction vector
        const normalized = point.clone().normalize();
        
        // Convert to spherical coordinates
        // phi: angle from Y-axis (0 to PI) - colatitude
        // theta: angle around Y-axis (0 to 2*PI) - longitude
        
        // For Y-up coordinate system:
        // - Y-axis points up (north pole at y=1, south pole at y=-1)
        // - phi = 0 at north pole, phi = PI at south pole
        const phi = Math.acos(Math.max(-1, Math.min(1, normalized.y)));
        
        // Longitude: angle around Y-axis
        // Standard: atan2(x, z) gives longitude where z=1 is 0°
        // Adjust so that longitude 0° is at the center of the map
        let theta = Math.atan2(normalized.x, normalized.z);
        
        // Map to UV coordinates [0, 1] for equirectangular projection
        // u: longitude, ranges from -180° to +180°, maps to 0 to 1
        // Standard world maps have 0° longitude (Greenwich) at the center
        // So we need: u = (theta + π) / (2π)
        let u = (theta + Math.PI) / (2 * Math.PI);
        
        // v: latitude, ranges from -90° to +90° (south to north)
        // phi is colatitude (0 at north pole, π at south pole)
        // For equirectangular: v = phi / π (north pole = 0, south pole = 1)
        // But standard maps have north at top, so v = phi / π is correct
        let v = phi / Math.PI;
        
        // Apply scale factor to zoom in/out on the map
        // This adjusts how much of the map is visible on the sphere
        if (this.mapScale !== undefined && this.mapScale !== 1.0) {
            // Scale around center (0.5, 0.5)
            u = 0.5 + (u - 0.5) * this.mapScale;
            v = 0.5 + (v - 0.5) * this.mapScale;
        }
        
        // Clamp to valid UV range
        return [
            Math.max(0, Math.min(1, u)),
            Math.max(0, Math.min(1, v))
        ];
    }
    
    // Sample pixel color from image data at UV coordinates
    // Accounts for equirectangular projection (standard 2:1 aspect ratio world map)
    sampleImage(uv, imageData) {
        const [u, v] = uv;
        
        // Clamp UV coordinates to [0, 1]
        const clampedU = Math.max(0, Math.min(1, u));
        const clampedV = Math.max(0, Math.min(1, v));
        
        // For equirectangular projection, maps are typically 2:1 aspect ratio
        // (width is twice the height). If the image doesn't match this, we need to adjust.
        // Standard equirectangular: 360° longitude / 180° latitude = 2:1 ratio
        const expectedAspectRatio = 2.0; // width/height for equirectangular
        const actualAspectRatio = imageData.width / imageData.height;
        
        let sampleU = clampedU;
        let sampleV = clampedV;
        
        // If the image aspect ratio is different from 2:1, adjust the sampling
        // to maintain proper geographic proportions
        if (Math.abs(actualAspectRatio - expectedAspectRatio) > 0.1) {
            // Scale U coordinate to account for aspect ratio difference
            // This ensures countries maintain their correct proportions
            if (actualAspectRatio > expectedAspectRatio) {
                // Image is wider than expected - center and crop horizontally
                const scale = expectedAspectRatio / actualAspectRatio;
                sampleU = 0.5 + (clampedU - 0.5) * scale;
            } else {
                // Image is narrower - we still use full width but might have distortion
                // In this case, keep as is since equirectangular should be 2:1
            }
        }
        
        // Convert UV to pixel coordinates
        const x = Math.floor(sampleU * imageData.width);
        const y = Math.floor(sampleV * imageData.height);
        
        // Clamp pixel coordinates to image bounds
        const pixelX = Math.max(0, Math.min(imageData.width - 1, x));
        const pixelY = Math.max(0, Math.min(imageData.height - 1, y));
        
        // Get pixel index in image data array (RGBA format)
        const index = (pixelY * imageData.width + pixelX) * 4;
        
        // Return RGBA values
        return [
            imageData.data[index],     // R
            imageData.data[index + 1], // G
            imageData.data[index + 2], // B
            imageData.data[index + 3]  // A
        ];
    }
    
    // Convert RGB to Hex and look up the countryId by color
    getCountryId(sample, countryMapping) {
        const [r, g, b] = sample;
        const hex = [r, g, b]
            .map((color) => color.toString(16).padStart(2, '0'))
            .join('');
        
        // Find matching country in mapping
        const countryEntry = countryMapping.find(([, colorHex]) => colorHex === hex);
        return countryEntry ? countryEntry[0] : null;
    }
    
    createGlobe() {
        // Stripe's implementation: Create 60,000 tiny dots and spiral them around the sphere
        const DOT_COUNT = 60000;
        
        // A hexagon with a radius of 2 pixels looks like a circle
        const dotGeometry = new THREE.CircleGeometry(2, 5);
        
        // Country mapping - assign a color to each ISO country code
        // This is a simplified version - you'd need the full mapping from Stripe
        const COUNTRY_MAPPING = [
            [0, '99cc99', 'at'], // Austria
            [1, '993333', 'au'], // Australia
            [2, 'cccc00', 'be'], // Belgium
            // Add more countries as needed - this is a sample
        ];
        
        // Map scale factor to adjust projection size
        // Values < 1.0 zoom in (make countries larger), > 1.0 zoom out (make countries smaller)
        // Default is 1.0 for correct equirectangular projection
        this.mapScale = 1; // Increased to zoom out and show more of the map
        
        // Store dot positions for UV mapping
        this.dotPositions = [];
        
        // Load the color-coded image then get each pixel's color
        const imageLoader = new THREE.ImageLoader();
        imageLoader.load('map.png', (mapImage) => {
            const imageData = this.getImageData(mapImage);
            this.mapImageData = imageData;
            
            // Log image dimensions for debugging
            console.log('Map image loaded:', imageData.width, 'x', imageData.height, 'aspect ratio:', imageData.width / imageData.height);
            
            // Now create the dots with colors
            this.createDotsWithColors(imageData, COUNTRY_MAPPING, DOT_COUNT);
        }, undefined, (error) => {
            console.error('Failed to load map.png:', error);
            // Fallback: create dots without colors
            this.createDotsWithColors(null, COUNTRY_MAPPING, DOT_COUNT);
        });
    }
    
    createDotsWithColors(imageData, countryMapping, DOT_COUNT) {
        const vector = new THREE.Vector3();
        
        // Pre-compute base circle vertices once
        const baseCircle = new THREE.CircleGeometry(2, 5);
        const basePositions = baseCircle.attributes.position.array;
        const baseIndices = baseCircle.index.array;
        const vertexCount = basePositions.length / 3;
        
        // Create merged geometry to hold all dots
        const mergedGeometry = new THREE.BufferGeometry();
        const mergedPositions = [];
        const mergedNormals = [];
        const mergedUvs = [];
        const mergedIndices = [];
        const mergedColors = [];
        
        let indexOffset = 0;
        
        // Default color (white) if no map data
        const defaultColor = new THREE.Color(0xffffff);
        
        // Create dots using spiral distribution algorithm from Stripe's code
        // Process in batches to avoid blocking the main thread
        const batchSize = 5000;
        let currentBatch = 0;
        
        const processBatch = () => {
            const start = currentBatch * batchSize;
            const end = Math.min(start + batchSize, DOT_COUNT + 1);
            
            for (let i = start; i < end; i++) {
                const phi = Math.acos(-1 + (2 * i) / DOT_COUNT);
                const theta = Math.sqrt(DOT_COUNT * Math.PI) * phi;
                
                // Pass the angle between this dot and the Y-axis (phi)
                // Pass this dot's angle around the y axis (theta)
                // Scale each position by the globe radius
                vector.setFromSphericalCoords(this.globeRadius, phi, theta);
                
                // Sample color from map image
                let dotColor = null;
                if (imageData) {
                    const uv = this.pointToUV(vector);
                    const sample = this.sampleImage(uv, imageData);
                    
                    // If there is no color data, skip this dot (as per Stripe's implementation)
                    if (!sample[3] || sample[3] === 0) {
                        continue; // Skip this dot - no land at this position
                    }
                    
                    // Create a dot if there is color data
                    const countryId = this.getCountryId(sample, countryMapping);
                    
                    // If we have a country mapping, use that color
                    // Otherwise, use the sampled color directly
                    if (countryId !== null) {
                        const countryEntry = countryMapping.find(([id]) => id === countryId);
                        if (countryEntry) {
                            dotColor = new THREE.Color('#' + countryEntry[1]);
                        }
                    } else {
                        // set dot color to black
                        dotColor = new THREE.Color(0,0,0)
                    }
                } else {
                    // No image data - use default color for all dots
                    dotColor = defaultColor;
                }
                
                // If still no color (shouldn't happen, but safety check)
                if (!dotColor) {
                    dotColor = defaultColor;
                }
                
                // Normalize vector for normal calculation
                const normal = new THREE.Vector3(vector.x / this.globeRadius, vector.y / this.globeRadius, vector.z / this.globeRadius);
                
                // Create rotation matrix to orient dot outward from sphere center
                const tempMatrix = new THREE.Matrix4();
                tempMatrix.lookAt(vector, new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 1, 0));
                
                // Transform and position each vertex of the base circle
                for (let j = 0; j < basePositions.length; j += 3) {
                    const vertex = new THREE.Vector3(
                        basePositions[j],
                        basePositions[j + 1],
                        basePositions[j + 2]
                    );
                    // Orient the vertex
                    vertex.applyMatrix4(tempMatrix);
                    // Position it on the sphere
                    vertex.add(vector);
                    
                    mergedPositions.push(vertex.x, vertex.y, vertex.z);
                    mergedNormals.push(normal.x, normal.y, normal.z);
                    mergedUvs.push(0, 0);
                    
                    // Add color for each vertex
                    mergedColors.push(dotColor.r, dotColor.g, dotColor.b);
                }
                
                // Add indices with offset
                for (let j = 0; j < baseIndices.length; j++) {
                    mergedIndices.push(baseIndices[j] + indexOffset);
                }
                
                indexOffset += vertexCount;
            }
            
            currentBatch++;
            
            if (end < DOT_COUNT + 1) {
                // Process next batch on next frame to avoid blocking
                requestAnimationFrame(processBatch);
            } else {
                // All batches complete - finalize geometry
                mergedGeometry.setAttribute('position', new THREE.Float32BufferAttribute(mergedPositions, 3));
                mergedGeometry.setAttribute('normal', new THREE.Float32BufferAttribute(mergedNormals, 3));
                mergedGeometry.setAttribute('uv', new THREE.Float32BufferAttribute(mergedUvs, 2));
                mergedGeometry.setAttribute('color', new THREE.Float32BufferAttribute(mergedColors, 3));
                mergedGeometry.setIndex(mergedIndices);
                mergedGeometry.computeBoundingSphere();
                
                // Material for dots - use vertex colors from the map
                const dotMaterial = new THREE.MeshBasicMaterial({
                    vertexColors: true,
                    opacity: 1,
                    transparent: true,
                    // change the below to THREE.DoubleSide to show the dots for a period of time when they rotate off the side
                    side: THREE.FrontSide, 
                    depthWrite: false
                });
                
                // Create the mesh
                this.globeMesh = new THREE.Mesh(mergedGeometry, dotMaterial);
                this.globeContainer.add(this.globeMesh);
            }
        };
        
        // Start processing batches
        processBatch();
    }
    
    setupLighting() {
        // For dots, we use MeshBasicMaterial which doesn't respond to lights
        // So lighting is optional - but we'll add subtle ambient for any future additions
        const ambientLight = new THREE.AmbientLight(0xffffff, 0.5);
        this.scene.add(ambientLight);
    }
    
    setupInteraction() {
        // Use window event listeners like globe-main.html
        // This ensures we catch all mouse events regardless of where they occur
        
        // Make canvas have grab cursor
        const canvas = this.canvas || this.renderer.domElement;
        if (canvas) {
            canvas.style.cursor = 'grab';
            canvas.style.userSelect = 'none';
        }
        
        // Store bound handlers
        this.mouseDownHandler = this.onMouseDown.bind(this);
        this.mouseMoveHandler = this.onMouseMove.bind(this);
        this.mouseUpHandler = this.onMouseUp.bind(this);
        
        // Add event listeners to window (matching globe-main.html)
        window.addEventListener('mousemove', this.mouseMoveHandler);
        window.addEventListener('mousedown', this.mouseDownHandler);
        window.addEventListener('mouseup', this.mouseUpHandler);
        window.addEventListener('mouseleave', this.mouseUpHandler);
        window.addEventListener('dblclick', this.onDoubleClick.bind(this));
        
        // Touch events for mobile
        window.addEventListener('touchstart', this.onTouchStart.bind(this), { passive: false });
        window.addEventListener('touchmove', this.onTouchMove.bind(this), { passive: false });
        window.addEventListener('touchend', this.onTouchEnd.bind(this));
    }
    
    onMouseDown(event) {
        // Only drag with left mouse button (matching globe-main.html)
        if (event.button === 0) {
            this.isDragging = true;
            this.previousMousePosition = {
                x: event.clientX,
                y: event.clientY
            };
            // Change cursor
            document.body.style.cursor = 'grabbing';
        }
    }
    
    onMouseMove(event) {
        // Handle rotation when dragging
        if (this.isDragging) {
            const deltaX = event.clientX - this.previousMousePosition.x;
            const deltaY = event.clientY - this.previousMousePosition.y;
            
            this.globeRotation.y += deltaX * this.mouseRotationSpeed;
            this.globeRotation.x += deltaY * this.mouseRotationSpeed;
            
            // Limit vertical rotation to prevent flipping
            this.globeRotation.x = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, this.globeRotation.x));
            
            // Apply rotation to the entire globe group (matching globe-main.html)
            this.globeContainer.rotation.y = this.globeRotation.y;
            this.globeContainer.rotation.x = this.globeRotation.x;
        } else {
            // Check for bullseye hover when not dragging
            this.checkBullseyeHover(event);
        }
        
        // Update previous mouse position on every move (matching globe-main.html)
        this.previousMousePosition = {
            x: event.clientX,
            y: event.clientY
        };
    }
    
    createTooltip() {
        // Create tooltip element
        this.tooltip = document.createElement('div');
        this.tooltip.id = 'bullseye-tooltip';
        this.tooltip.style.cssText = `
            position: fixed;
            background: rgba(0, 0, 0, 0.85);
            color: white;
            padding: 10px 15px;
            border-radius: 6px;
            font-size: 14px;
            pointer-events: none;
            z-index: 1000;
            display: none;
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
            box-shadow: 0 4px 12px rgba(0, 0, 0, 0.3);
            max-width: 250px;
        `;
        document.body.appendChild(this.tooltip);
    }

    createAutoTooltip() {
        this.autoTooltip = document.createElement('div');
        this.autoTooltip.id = 'auto-tooltip';
        this.autoTooltip.style.cssText = `
            position: fixed;
            background: rgba(0, 0, 0, 0.85);
            color: white;
            padding: 8px 14px;
            border-radius: 6px;
            font-size: 13px;
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
            pointer-events: none;
            z-index: 1000;
            opacity: 0;
            transition: opacity 0.3s ease;
            white-space: nowrap;
            box-shadow: 0 2px 10px rgba(0,0,0,0.3);
        `;
        document.body.appendChild(this.autoTooltip);
        this.currentAutoTooltipProject = null;
    }

    // Find the project most directly facing the camera
    getMostCenteredVisibleProject() {
        if (!this.permanentBullseyes || this.permanentBullseyes.length === 0) {
            return null;
        }

        let bestProject = null;
        let bestScore = -1;

        // Camera is at (0, 0, 2000) in world space, looking at origin
        const cameraPos = this.camera.position;

        for (const bullseye of this.permanentBullseyes) {
            // Get the centerDot's world position (accounts for globe rotation)
            const worldPos = new THREE.Vector3();
            bullseye.centerDot.getWorldPosition(worldPos);

            // Vector from world origin to the point (this is the surface normal direction)
            const surfaceNormal = worldPos.clone().normalize();

            // Vector from point to camera
            const toCamera = new THREE.Vector3().subVectors(cameraPos, worldPos).normalize();

            // Dot product: 1 = directly facing, 0 = edge, -1 = facing away
            const dotProduct = surfaceNormal.dot(toCamera);

            // Only consider if clearly facing camera
            if (dotProduct > 0.5 && dotProduct > bestScore) {
                bestScore = dotProduct;
                bestProject = bullseye;
            }
        }

        return bestProject;
    }

    // Convert 3D world position to 2D screen coordinates
    projectToScreen(bullseye) {
        const worldPos = new THREE.Vector3();
        bullseye.centerDot.getWorldPosition(worldPos);

        const projected = worldPos.clone().project(this.camera);

        return {
            x: (projected.x + 1) / 2 * window.innerWidth,
            y: (-projected.y + 1) / 2 * window.innerHeight
        };
    }

    // Update auto-tooltip position and content each frame
    updateAutoTooltip() {
        if (!this.autoTooltip) return;

        const project = this.getMostCenteredVisibleProject();

        if (project && project !== this.currentAutoTooltipProject) {
            // New project came into view
            this.currentAutoTooltipProject = project;

            // Update content
            this.autoTooltip.textContent = project.projectName;

            // Position near the marker
            const screenPos = this.projectToScreen(project);
            this.autoTooltip.style.left = (screenPos.x + 20) + 'px';
            this.autoTooltip.style.top = (screenPos.y - 15) + 'px';

            // Show tooltip
            this.autoTooltip.style.opacity = '1';
        } else if (!project) {
            // No project in view
            this.autoTooltip.style.opacity = '0';
            this.currentAutoTooltipProject = null;
        } else if (project === this.currentAutoTooltipProject) {
            // Same project - just update position as globe rotates
            const screenPos = this.projectToScreen(project);
            this.autoTooltip.style.left = (screenPos.x + 20) + 'px';
            this.autoTooltip.style.top = (screenPos.y - 15) + 'px';
        }
    }

    checkBullseyeHover(event) {
        // Convert mouse position to normalized device coordinates
        const rect = this.canvas.getBoundingClientRect();
        this.mouse.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
        this.mouse.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
        
        // Update raycaster
        this.raycaster.setFromCamera(this.mouse, this.camera);
        
        // Check intersections with bullseye center dots
        const bullseyeObjects = this.permanentBullseyes.map(b => b.centerDot);
        const intersects = this.raycaster.intersectObjects(bullseyeObjects, false);
        
        if (intersects.length > 0) {
            const intersectedObject = intersects[0].object;
            const bullseye = this.permanentBullseyes.find(b => b.centerDot === intersectedObject);
            
            if (bullseye) {
                if (bullseye !== this.hoveredBullseye) {
                    this.hoveredBullseye = bullseye;
                    this.canvas.style.cursor = 'pointer';
                }
                // Always update tooltip position when hovering
                this.showTooltip(event, bullseye);
            }
        } else {
            if (this.hoveredBullseye) {
                this.hideTooltip();
                this.hoveredBullseye = null;
                this.canvas.style.cursor = 'grab';
            }
        }
    }
    
    showTooltip(event, bullseye) {
        if (!this.tooltip) return;
        
        // Set tooltip content
        this.tooltip.innerHTML = `
            <div style="font-weight: 600; margin-bottom: 4px;">${bullseye.projectName || 'Project'}</div>
            <div style="font-size: 12px; color: #ccc;">${bullseye.supplierName || 'Supplier'}</div>
        `;
        
        // Position tooltip near cursor
        const offset = 15;
        this.tooltip.style.left = (event.clientX + offset) + 'px';
        this.tooltip.style.top = (event.clientY + offset) + 'px';
        
        // Ensure tooltip stays within viewport
        this.tooltip.style.display = 'block';
        const tooltipRect = this.tooltip.getBoundingClientRect();
        if (tooltipRect.right > window.innerWidth) {
            this.tooltip.style.left = (event.clientX - tooltipRect.width - offset) + 'px';
        }
        if (tooltipRect.bottom > window.innerHeight) {
            this.tooltip.style.top = (event.clientY - tooltipRect.height - offset) + 'px';
        }
    }
    
    hideTooltip() {
        if (this.tooltip) {
            this.tooltip.style.display = 'none';
        }
    }
    
    onMouseUp() {
        this.isDragging = false;
        // Reset cursor (but keep pointer if hovering over bullseye)
        if (!this.hoveredBullseye) {
            this.canvas.style.cursor = 'grab';
        }
    }
    
    onTouchStart(event) {
        if (event.touches.length === 1) {
            this.isDragging = true;
            this.previousMousePosition = {
                x: event.touches[0].clientX,
                y: event.touches[0].clientY
            };
            event.preventDefault();
        }
    }
    
    onTouchMove(event) {
        if (!this.isDragging || event.touches.length !== 1) return;
        
        const deltaX = event.touches[0].clientX - this.previousMousePosition.x;
        const deltaY = event.touches[0].clientY - this.previousMousePosition.y;
        
        this.globeRotation.y += deltaX * this.mouseRotationSpeed;
        this.globeRotation.x += deltaY * this.mouseRotationSpeed;
        
        // Limit vertical rotation to prevent flipping
        this.globeRotation.x = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, this.globeRotation.x));
        
        // Apply rotation to the entire globe group
        this.globeContainer.rotation.y = this.globeRotation.y;
        this.globeContainer.rotation.x = this.globeRotation.x;
        
        this.previousMousePosition = {
            x: event.touches[0].clientX,
            y: event.touches[0].clientY
        };
        event.preventDefault();
    }
    
    onTouchEnd() {
        this.isDragging = false;
    }
    
    onDoubleClick(event) {
        // Toggle rotation on double-click
        this.rotationEnabled = !this.rotationEnabled;
    }
    
    startIdleRotation() {
        // Only auto-rotate if not being dragged and rotation is enabled
        const autoRotationSpeed = 0.0008; // Gentle auto-rotation
        let lastTime = 0;
        const rotate = (currentTime) => {
            if (!this.isDragging && this.rotationEnabled) {
                const delta = (currentTime - lastTime) / 1000;
                // Update stored rotation value and apply it
                this.globeRotation.y += autoRotationSpeed;
                this.globeContainer.rotation.y = this.globeRotation.y;
                lastTime = currentTime;
            } else {
                lastTime = currentTime;
            }
            requestAnimationFrame(rotate);
        };
        requestAnimationFrame(rotate);
    }
    
    // Throttle function (using lodash if available, otherwise simple implementation)
    throttle(func, wait) {
        if (typeof _.throttle === 'function') {
            return _.throttle(func, wait);
        }
        
        // Fallback throttle implementation
        let timeout;
        let previous = 0;
        return function(...args) {
            const now = Date.now();
            const remaining = wait - (now - previous);
            
            if (remaining <= 0 || remaining > wait) {
                if (timeout) {
                    clearTimeout(timeout);
                    timeout = null;
                }
                previous = now;
                func.apply(this, args);
            } else if (!timeout) {
                timeout = setTimeout(() => {
                    previous = Date.now();
                    timeout = null;
                    func.apply(this, args);
                }, remaining);
            }
        };
    }
    
    
    // Convert lat/long to a point object with all required data
    createPointFromLatLong(lat, lon) {
        const radius = this.globeRadius;
        
        // Convert lat/lon to 3D coordinates
        // Note the negative sign on x to correctly orient the globe
        const phi = (90 - lat) * Math.PI / 180;
        // Apply -0.25 offset to theta to correct longitude for bullseye positioning
        // This converts the -0.25 UV offset to radians: -0.25 * 2π = -π/2
        // This is where the bullseye offset is made so it lines up correctly with the map 
        const theta = (lon + 180) * Math.PI / 180 - Math.PI / 2;
        
        // Lift the points slightly off the globe's surface for better visibility
        const pointRadius = radius * 1.005; // 0.5% larger than globe radius
        const x = -pointRadius * Math.sin(phi) * Math.cos(theta);
        const y = pointRadius * Math.cos(phi);
        const z = pointRadius * Math.sin(phi) * Math.sin(theta);
        
        // Calculate normal (normalized position vector)
        const normal = new THREE.Vector3(x, y, z).normalize();
        
        // Create position vector
        const position = new THREE.Vector3(x, y, z);
        
        // Create point object matching the structure used by landPoints
        return {
            index: -1, // Not in landPoints array
            position: position,
            originalPosition: position.clone(),
            userData: {
                originalPosition: position.clone(),
                hovering: false,
                phi: phi,
                theta: theta
            }
        };
    }
    
    // Function to create a permanent bullseye at a specified end point (without expanding rings)
    createPermanentBullseye(position, color, projectName = '', supplierName = '', pathway = '', lat = null, lon = null) {
        // Ensure color is a THREE.Color object
        let impactColor;
        if (color instanceof THREE.Color) {
            impactColor = color;
        } else if (color !== undefined && color !== null) {
            impactColor = new THREE.Color(color);
        } else {
            impactColor = new THREE.Color(0x88eeff);
        }
        
        const lightenedColor = impactColor.clone().lerp(new THREE.Color(0xffffff), 0.4);
        const config = this.bullseyeConfig;
        
        // Create center dot
        const centerDotGeometry = new THREE.CircleGeometry(config.bullseyeSize, 24);
        const centerDotMaterial = new THREE.MeshBasicMaterial({
            color: impactColor,
            side: THREE.FrontSide,
            transparent: false, // Make fully opaque for better color visibility
            depthWrite: true,
            blending: THREE.NormalBlending,
            toneMapped: false
        });
        
        const centerDot = new THREE.Mesh(centerDotGeometry, centerDotMaterial);
        centerDot.position.copy(position);
        
        // Move it slightly away from globe to avoid z-fighting
        // Scale the offset proportionally to globe radius
        const directionFromCenter = position.clone().normalize();
        const offsetScale = this.globeRadius / 11; // Scale factor for offset
        centerDot.position.add(directionFromCenter.multiplyScalar(0.008 * offsetScale));
        
        // Make it tangent to the globe surface, facing outward
        centerDot.lookAt(new THREE.Vector3(0, 0, 0));
        // Rotate 180 degrees so front face points outward instead of inward
        centerDot.rotateY(Math.PI);
        
        // Add to globe group
        this.globeContainer.add(centerDot);
        
        // Create middle ring
        const middleRingGeometry = new THREE.RingGeometry(config.bullseyeSize * 1.22, config.bullseyeRingSize, 24);
        const middleRingMaterial = new THREE.MeshBasicMaterial({
            color: lightenedColor,
            side: THREE.FrontSide,
            transparent: true,
            opacity: 0.8,
            depthWrite: true,
            blending: THREE.NormalBlending,
            toneMapped: false
        });
        
        const middleRing = new THREE.Mesh(middleRingGeometry, middleRingMaterial);
        middleRing.position.copy(centerDot.position);
        middleRing.lookAt(new THREE.Vector3(0, 0, 0));
        // Rotate 180 degrees so front face points outward instead of inward
        middleRing.rotateY(Math.PI);
        
        // Add to globe group
        this.globeContainer.add(middleRing);
        
        // Return object for tracking (no expanding rings, no animation needed)
        return {
            centerDot: centerDot,
            centerDotMaterial: centerDotMaterial,
            middleRing: middleRing,
            middleRingMaterial: middleRingMaterial,
            isSpecifiedEndPoint: true, // Mark as specified end point so it never fades
            position: position.clone(),
            projectName: projectName,
            supplierName: supplierName,
            pathway: pathway,
            lat: lat,
            lon: lon
        };
    }
    
    // Initialize specified endpoints with default coordinates
    initializeSpecifiedEndpoints() {
        // User-specified end point coordinates (lat, lon pairs) with colors
        // Each endpoint can have an optional color property (hex format)
        const specifiedEndPoints = [{lat: 29.7601, lon: -95.3701, project_name: "48forty – Houston", supplier_name: "LOCOAL", pathway: "biomass_carbon_removal_and_storage", color: 0xF7C954}, {lat: -30.5595, lon: 22.9375, project_name: "B10 - Brondal #1", supplier_name: "B10", pathway: "biomass_carbon_removal_and_storage", color: 0xF7C954}, {lat: 44.7677, lon: -93.2777, project_name: "Burnsville", supplier_name: "Carba", pathway: "biomass_carbon_removal_and_storage", color: 0xF7C954}, {lat: 40.3083174, lon: -105.0810924, project_name: "Capital Link's Berthoud Facility", supplier_name: "Capital Link Green", pathway: "biomass_carbon_removal_and_storage", color: 0xF7C954}, {lat: 26.4512, lon: 92.1058, project_name: "Carboneers & Terrafront High Tech Biochar", supplier_name: "Carboneers", pathway: "biomass_carbon_removal_and_storage", color: 0xF7C954}, {lat: 39.1041, lon: -122.2654, project_name: "CarbonZero.eco - Williams", supplier_name: "CarbonZero", pathway: "biomass_carbon_removal_and_storage", color: 0xF7C954}, {lat: 30.916251, lon: -92.297908, project_name: "Charm Bio-oil Geologic Storage", supplier_name: "Charm Industrial", pathway: "biomass_carbon_removal_and_storage", color: 0xF7C954}, {lat: 7.9465, lon: -1.0232, project_name: "Cocoa Biochar Carboneers", supplier_name: "Carboneers", pathway: "biomass_carbon_removal_and_storage", color: 0xF7C954}, {lat: 36.7783, lon: -119.4179, project_name: "Corigin-1: BioChar Q3-25", supplier_name: "Corigin", pathway: "biomass_carbon_removal_and_storage", color: 0xF7C954}, {lat: 20.5937, lon: 78.9629, project_name: "Darjeeling Revival: Alt x MOL", supplier_name: "Alt Carbon", pathway: "enhanced_weathering", color: 0xD376DD}, {lat: 20.5937, lon: 78.9629, project_name: "Darjeeling Revival: Monsoon Harvest", supplier_name: "Alt Carbon", pathway: "enhanced_weathering", color: 0xD376DD}, {lat: 27.036007, lon: 88.262672, project_name: "Darjeeling Revival Project", supplier_name: "Alt Carbon", pathway: "enhanced_weathering", color: 0xD376DD}, {lat: 52.030589, lon: -113.947993, project_name: "Deep Sky Alpha", supplier_name: "Deep Sky", pathway: "direct_air_capture", color: 0xD2675C}, {lat: 37.96676121453887, lon: -97.94108576138514, project_name: "Great Plains Organic Waste Sequestration", supplier_name: "Vaulted Deep", pathway: "biomass_carbon_removal_and_storage", color: 0xF7C954}, {lat: 37.4316, lon: -78.6569, project_name: "Hampton Roads WAE Project", supplier_name: "CREW Carbon", pathway: "marine", color: 0x6C9ADA}, {lat: 40.4837, lon: -124.1028, project_name: "Humboldt Sawmill Company (HSC)", supplier_name: "Pacific Biochar", pathway: "biomass_carbon_removal_and_storage", color: 0xF7C954}, {lat: 1.428585, lon: 16.174901, project_name: "INTERCARBO", supplier_name: "Interholco", pathway: "biomass_carbon_removal_and_storage", color: 0xF7C954}, {lat: 49.8175, lon: 15.473, project_name: "Karbotech one", supplier_name: "agriCARBON", pathway: "biomass_carbon_removal_and_storage", color: 0xF7C954}, {lat: 60.472, lon: 8.4689, project_name: "Kvina River CDR Project", supplier_name: "CarbonRun", pathway: "marine", color: 0x6C9ADA}, {lat: 34.29, lon: -92.4257, project_name: "Loblolly Project", supplier_name: "Graphyte", pathway: "biomass_carbon_removal_and_storage", color: 0xF7C954}, {lat: 45.0778, lon: -63.5467, project_name: "Moser River", supplier_name: "CarbonRun", pathway: "marine", color: 0x6C9ADA}, {lat: -35.6751, lon: -71.543, project_name: "MVC Biochar", supplier_name: "Carbono Capital", pathway: "biomass_carbon_removal_and_storage", color: 0xF7C954}, {lat: 41.28892135620117, lon: -72.90184020996094, project_name: "New England WAE Project", supplier_name: "CREW Carbon", pathway: "marine", color: 0x6C9ADA}, {lat: 45.0, lon: -63.0, project_name: "Nova Scotia Mineral OAE Project", supplier_name: "Planetary", pathway: "marine", color: 0x6C9ADA}, {lat: 52.15301779641782, lon: -106.66656492670393, project_name: "Ontario Avenue Bio-Oil Sequestration", supplier_name: "NULIFE GreenTech", pathway: "biomass_carbon_removal_and_storage", color: 0xF7C954}, {lat: -23.5558, lon: -46.6396, project_name: "Project Araçari", supplier_name: "InPlanet", pathway: "enhanced_weathering", color: 0xD376DD}, {lat: -23.988161, lon: -51.389236, project_name: "Project Carcará", supplier_name: "Terradot", pathway: "enhanced_weathering", color: 0xD376DD}, {lat: 36.2137, lon: -115.1771, project_name: "Project Juniper", supplier_name: "Clairity", pathway: "direct_air_capture", color: 0xD2675C}, {lat: 25.2684, lon: 56.2867, project_name: "Project Moringa", supplier_name: "Sirona Technologies", pathway: "direct_air_capture", color: 0xD2675C}, {lat: 19.7515, lon: 75.7139, project_name: "Project Nandani", supplier_name: "Ground Up", pathway: "biomass_carbon_removal_and_storage", color: 0xF7C954}, {lat: -22.4149, lon: -47.5651, project_name: "Project Serra da Mantiqueira", supplier_name: "InPlanet", pathway: "enhanced_weathering", color: 0xD376DD}, {lat: 37.966, lon: -97.941, project_name: "Range & Plains Biochar", supplier_name: "Charm Industrial", pathway: "biomass_carbon_removal_and_storage", color: 0xF7C954}, {lat: 27.0238, lon: 74.2179, project_name: "Satyapura Biochar Project", supplier_name: "Equilibrium", pathway: "biomass_carbon_removal_and_storage", color: 0xF7C954}, {lat: 22.05505, lon: 79.33347, project_name: "Seoni Enhanced Rock Weathering Project", supplier_name: "Mati", pathway: "enhanced_weathering", color: 0xD376DD}, {lat: 33.744635, lon: -118.262743, project_name: "TIRE Project", supplier_name: "Vaulted Deep", pathway: "biomass_carbon_removal_and_storage", color: 0xF7C954}, {lat: 35.7688, lon: -119.2471, project_name: "Treehouse Plant 1", supplier_name: "Sitos Group", pathway: "biomass_carbon_removal_and_storage", color: 0xF7C954}, {lat: 38.3749, lon: -83.4905, project_name: "U.S. Agroforestry & Reforestation using Long-term Leases", supplier_name: "Propagate", pathway: "reforestation", color: 0x6EC45F}, {lat: 35.808068, lon: -78.620578, project_name: "US Southeast Enhanced Weathering Project", supplier_name: "Lithos", pathway: "enhanced_weathering", color: 0xD376DD}, {lat: 21.100553, lon: 77.054231, project_name: "Varhad Industrial Cotton Stalk Biochar Project", supplier_name: "Varhad", pathway: "biomass_carbon_removal_and_storage", color: 0xF7C954}, {lat: 50.25043805893067, lon: 6.667868280443328, project_name: "ZX-24 Vulkaneifel", supplier_name: "ZeroEx", pathway: "enhanced_weathering", color: 0xD376DD}]
        
        // Convert specified end points to point objects
        const specifiedEndPointObjects = specifiedEndPoints.map(coord => {
            const point = this.createPointFromLatLong(coord.lat, coord.lon);
            // Store the color with the point object
            point.color = coord.color;
            return point;
        });
        
        // Store for potential arc creation
        this.specifiedEndPointObjects = specifiedEndPointObjects;
        console.log('Stored specifiedEndPointObjects:', this.specifiedEndPointObjects.length, 'endpoints');

        // Initialize bullseyes at all specified end points on page load
        specifiedEndPointObjects.forEach((endPoint, index) => {
            // Get color from the endpoint list, or default to cyan if not specified
            const colorValue = specifiedEndPoints[index].color;
            let bullseyeColor;
            
            if (colorValue !== undefined && colorValue !== null) {
                bullseyeColor = new THREE.Color(colorValue);
            } else {
                bullseyeColor = new THREE.Color(0x88eeff);
            }
            
            // Get project info from the endpoint data
            const projectName = specifiedEndPoints[index].project_name || '';
            const supplierName = specifiedEndPoints[index].supplier_name || '';
            const pathway = specifiedEndPoints[index].pathway || '';
            const lat = specifiedEndPoints[index].lat;
            const lon = specifiedEndPoints[index].lon;

            const bullseye = this.createPermanentBullseye(endPoint.position, bullseyeColor, projectName, supplierName, pathway, lat, lon);
            this.permanentBullseyes.push(bullseye);
        });
        
        console.log(`Initialized ${this.permanentBullseyes.length} specified endpoint bullseyes`);
        console.log('Bullseye config:', this.bullseyeConfig);
        console.log('Specified endpoints:', specifiedEndPointObjects.map(ep => ep.position));
        console.log('Globe radius:', this.globeRadius);
    }

    handleResize() {
        this.camera.aspect = window.innerWidth / window.innerHeight;
        this.camera.updateProjectionMatrix();
        this.renderer.setSize(window.innerWidth, window.innerHeight);
    }

    // Enable/disable mouse and touch interaction
    setMouseInteractionEnabled(enabled) {
        this.mouseInteractionEnabled = enabled;

        if (enabled) {
            // Re-add event listeners
            window.addEventListener('mousemove', this.mouseMoveHandler);
            window.addEventListener('mousedown', this.mouseDownHandler);
            window.addEventListener('mouseup', this.mouseUpHandler);
            window.addEventListener('mouseleave', this.mouseUpHandler);
            window.addEventListener('touchstart', this.onTouchStart.bind(this), { passive: false });
            window.addEventListener('touchmove', this.onTouchMove.bind(this), { passive: false });
            window.addEventListener('touchend', this.onTouchEnd.bind(this));
            if (this.canvas) {
                this.canvas.style.cursor = 'grab';
            }
        } else {
            // Remove event listeners
            window.removeEventListener('mousemove', this.mouseMoveHandler);
            window.removeEventListener('mousedown', this.mouseDownHandler);
            window.removeEventListener('mouseup', this.mouseUpHandler);
            window.removeEventListener('mouseleave', this.mouseUpHandler);
            window.removeEventListener('touchstart', this.onTouchStart.bind(this));
            window.removeEventListener('touchmove', this.onTouchMove.bind(this));
            window.removeEventListener('touchend', this.onTouchEnd.bind(this));
            this.isDragging = false;
            if (this.canvas) {
                this.canvas.style.cursor = 'default';
            }
        }
    }

    // Apply rotation from gesture controller
    applyGestureRotation(deltaX, deltaY) {
        this.globeRotation.y += deltaX;
        this.globeRotation.x += deltaY;

        // Clamp vertical rotation to prevent flipping
        this.globeRotation.x = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, this.globeRotation.x));

        // Apply to globe container
        this.globeContainer.rotation.y = this.globeRotation.y;
        this.globeContainer.rotation.x = this.globeRotation.x;
    }

    // Apply zoom from gesture controller
    applyGestureZoom(delta) {
        if (this.targetZoom === undefined) {
            this.targetZoom = this.camera.position.z;
        }
        this.targetZoom = Math.max(1200, Math.min(3000, this.targetZoom - delta));
    }

    // Smooth zoom interpolation
    updateZoom() {
        if (this.targetZoom !== undefined) {
            const currentZ = this.camera.position.z;
            const newZ = currentZ + (this.targetZoom - currentZ) * 0.15;
            this.camera.position.z = newZ;
        }
    }

    animate(time = 0) {
        requestAnimationFrame((t) => this.animate(t));

        // Update smooth zoom
        this.updateZoom();

        // Update auto-tooltip for most centered visible project
        this.updateAutoTooltip();

        // Render the scene
        this.renderer.render(this.scene, this.camera);
    }
}

// Initialize globe when DOM is ready and expose globally
let globe;
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
        globe = new Globe();
        window.globe = globe;
    });
} else {
    globe = new Globe();
    window.globe = globe;
}


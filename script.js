// DOM Elements
const inputVideo = document.getElementById('input-video');
const outputCanvas = document.getElementById('output-canvas');
const loadingIndicator = document.getElementById('loading-indicator');
const cameraErrorMessage = document.getElementById('camera-error');
const threeContainer = document.getElementById('three-container');
const startSquatsButton = document.getElementById('start-squats');
const startPushupsButton = document.getElementById('start-pushups');
const stopExerciseButton = document.getElementById('stop-exercise');
const currentExerciseElement = document.getElementById('current-exercise');
const repCounterElement = document.getElementById('rep-counter');
const exerciseStatusElement = document.getElementById('exercise-status');
const feedbackTextElement = document.getElementById('feedback-text');

// Global Variables
let camera;
let pose;
let activeExercise = null;
let repCount = 0;
let exercisePhase = 'waiting'; // waiting, descent, ascent, down, up
let lastPoseData = null;
let feedbackMessages = [];
let renderer, scene, camera3D;
let annotations = [];

// Exercise thresholds and parameters
const exerciseParams = {
    squats: {
        hipKneeAngleThreshold: 120, // degrees - smaller means deeper squat
        backAngleThreshold: 45, // max forward lean in degrees
        kneeForwardThreshold: 50, // knee should not go too far forward (percentage of ankle-hip distance)
    },
    pushups: {
        elbowAngleBottomThreshold: 90, // minimum elbow bend at bottom position
        elbowAngleTopThreshold: 160, // minimum elbow extension at top
        backStraightThreshold: 15, // max degrees off horizontal
        minLoweringDepth: 0.85, // shoulder must lower to this fraction of arm length
    }
};

// Initialize the application
async function init() {
    try {
        // Set up ThreeJS for 3D annotations
        setupThreeJS();
        
        // Set up MediaPipe Pose
        await setupPose();
        
        // Set up camera
        await setupCamera();
        
        // Add event listeners
        setupEventListeners();
        
        loadingIndicator.style.display = 'none';
    } catch (error) {
        console.error('Initialization error:', error);
        loadingIndicator.style.display = 'none';
        cameraErrorMessage.style.display = 'block';
    }
}

// Set up ThreeJS for 3D visualizations
function setupThreeJS() {
    // Create a renderer
    renderer = new THREE.WebGLRenderer({ alpha: true });
    renderer.setSize(threeContainer.clientWidth, threeContainer.clientHeight);
    renderer.setClearColor(0x000000, 0);
    threeContainer.appendChild(renderer.domElement);
    
    // Create a scene
    scene = new THREE.Scene();
    
    // Create a camera
    camera3D = new THREE.PerspectiveCamera(
        75, 
        threeContainer.clientWidth / threeContainer.clientHeight, 
        0.1, 
        1000
    );
    camera3D.position.z = 5;
    
    // Add lighting
    const ambientLight = new THREE.AmbientLight(0xffffff, 0.6);
    scene.add(ambientLight);
    
    const directionalLight = new THREE.DirectionalLight(0xffffff, 0.8);
    directionalLight.position.set(0, 10, 10);
    scene.add(directionalLight);
    
    // Handle window resize
    window.addEventListener('resize', () => {
        camera3D.aspect = threeContainer.clientWidth / threeContainer.clientHeight;
        camera3D.updateProjectionMatrix();
        renderer.setSize(threeContainer.clientWidth, threeContainer.clientHeight);
    });
    
    // Initial render
    renderer.render(scene, camera3D);
}

// Set up MediaPipe Pose
async function setupPose() {
    pose = new window.Pose({
        locateFile: (file) => {
            return `https://cdn.jsdelivr.net/npm/@mediapipe/pose/${file}`;
        }
    });
    
    pose.setOptions({
        modelComplexity: 1,
        smoothLandmarks: true,
        minDetectionConfidence: 0.5,
        minTrackingConfidence: 0.5
    });
    
    pose.onResults(onPoseResults);
}

// Set up camera
async function setupCamera() {
    camera = new window.Camera(inputVideo, {
        onFrame: async () => {
            await pose.send({ image: inputVideo });
        },
        width: 1280,
        height: 720
    });
    
    await camera.start();
}

// Set up event listeners
function setupEventListeners() {
    startSquatsButton.addEventListener('click', () => startExercise('squats'));
    startPushupsButton.addEventListener('click', () => startExercise('pushups'));
    stopExerciseButton.addEventListener('click', stopExercise);
}

// Start the selected exercise
function startExercise(exercise) {
    activeExercise = exercise;
    repCount = 0;
    exercisePhase = 'waiting';
    feedbackMessages = [];
    
    // Update UI
    startSquatsButton.disabled = true;
    startPushupsButton.disabled = true;
    stopExerciseButton.disabled = false;
    currentExerciseElement.textContent = exercise === 'squats' ? 'Squats' : 'Push-Ups';
    repCounterElement.textContent = '0';
    exerciseStatusElement.textContent = 'Get Ready...';
    feedbackTextElement.textContent = 'Position yourself in the camera view';
    
    // Clear 3D annotations
    clearAnnotations();
}

// Stop the current exercise
function stopExercise() {
    activeExercise = null;
    
    // Update UI
    startSquatsButton.disabled = false;
    startPushupsButton.disabled = false;
    stopExerciseButton.disabled = true;
    currentExerciseElement.textContent = 'None';
    exerciseStatusElement.textContent = 'Ready';
    feedbackTextElement.textContent = 'Choose an exercise to begin';
    
    // Clear 3D annotations
    clearAnnotations();
}

// Handle pose detection results
function onPoseResults(results) {
    // Draw pose landmarks on canvas
    const ctx = outputCanvas.getContext('2d');
    
    // Set canvas dimensions to match video
    outputCanvas.width = results.image.width;
    outputCanvas.height = results.image.height;
    
    // Draw the camera image
    ctx.save();
    ctx.clearRect(0, 0, outputCanvas.width, outputCanvas.height);
    ctx.drawImage(results.image, 0, 0, outputCanvas.width, outputCanvas.height);
    
    // If pose is detected
    if (results.poseLandmarks) {
        // Store the pose data for analysis
        lastPoseData = results.poseLandmarks;
        
        // Draw custom landmarks with color based on feedback
        drawCustomLandmarks(ctx, results.poseLandmarks);
        
        // Process exercise if active
        if (activeExercise) {
            if (activeExercise === 'squats') {
                processSquats(results.poseLandmarks);
            } else if (activeExercise === 'pushups') {
                processPushups(results.poseLandmarks);
            }
            
            // Update feedback UI
            updateFeedbackUI();
            
            // Update 3D annotations
            updateAnnotations(results.poseLandmarks);
        }
    }
    
    ctx.restore();
}

// Draw custom landmarks with color-coding
function drawCustomLandmarks(ctx, landmarks) {
    // Define connections for human pose
    const connections = [
        // Torso
        [11, 12], [12, 24], [24, 23], [23, 11],
        // Left arm
        [11, 13], [13, 15], [15, 17], [15, 19], [15, 21],
        // Right arm
        [12, 14], [14, 16], [16, 18], [16, 20], [16, 22],
        // Left leg
        [23, 25], [25, 27], [27, 29], [27, 31], [27, 31],
        // Right leg
        [24, 26], [26, 28], [28, 30], [28, 32]
    ];
    
    // Draw connections
    ctx.lineWidth = 5;
    
    for (const [i, j] of connections) {
        const startPoint = landmarks[i];
        const endPoint = landmarks[j];
        
        if (startPoint.visibility < 0.5 || endPoint.visibility < 0.5) continue;
        
        const bodyPart = getBodyPartFromConnection(i, j);
        const color = getColorForBodyPart(bodyPart);
        
        ctx.strokeStyle = color;
        ctx.beginPath();
        ctx.moveTo(startPoint.x * ctx.canvas.width, startPoint.y * ctx.canvas.height);
        ctx.lineTo(endPoint.x * ctx.canvas.width, endPoint.y * ctx.canvas.height);
        ctx.stroke();
    }
    
    // Draw landmarks
    ctx.fillStyle = 'white';
    landmarks.forEach((landmark, index) => {
        if (landmark.visibility < 0.5) return;
        
        const bodyPart = getBodyPartFromLandmark(index);
        ctx.fillStyle = getColorForBodyPart(bodyPart);
        
        ctx.beginPath();
        ctx.arc(
            landmark.x * ctx.canvas.width,
            landmark.y * ctx.canvas.height,
            6, 0, 2 * Math.PI
        );
        ctx.fill();
    });
}

// Maps landmark connections to body parts
function getBodyPartFromConnection(i, j) {
    // Torso
    if ((i === 11 && j === 12) || (i === 12 && j === 24) || 
        (i === 24 && j === 23) || (i === 23 && j === 11)) {
        return 'torso';
    }
    // Arms
    else if ((i === 11 && j === 13) || (i === 13 && j === 15) ||
             (i === 12 && j === 14) || (i === 14 && j === 16)) {
        return 'arms';
    }
    // Forearms and hands
    else if ((i === 15 && (j === 17 || j === 19 || j === 21)) ||
             (i === 16 && (j === 18 || j === 20 || j === 22))) {
        return 'forearms';
    }
    // Upper legs
    else if ((i === 23 && j === 25) || (i === 24 && j === 26)) {
        return 'upperLegs';
    }
    // Lower legs and feet
    else if ((i === 25 && j === 27) || (i === 26 && j === 28) ||
             (i === 27 && (j === 29 || j === 31)) || 
             (i === 28 && (j === 30 || j === 32))) {
        return 'lowerLegs';
    }
    
    return 'other';
}

// Maps landmark index to body part
function getBodyPartFromLandmark(index) {
    // Head and face
    if (index >= 0 && index <= 10) {
        return 'head';
    }
    // Shoulders
    else if (index === 11 || index === 12) {
        return 'shoulders';
    }
    // Arms
    else if (index === 13 || index === 14) {
        return 'arms';
    }
    // Elbows
    else if (index === 15 || index === 16) {
        return 'elbows';
    }
    // Wrists and hands
    else if (index >= 17 && index <= 22) {
        return 'hands';
    }
    // Hips
    else if (index === 23 || index === 24) {
        return 'hips';
    }
    // Knees
    else if (index === 25 || index === 26) {
        return 'knees';
    }
    // Ankles and feet
    else if (index >= 27 && index <= 32) {
        return 'feet';
    }
    
    return 'other';
}

// Get color for body part based on feedback
function getColorForBodyPart(bodyPart) {
    // Default color is green (correct form)
    let color = 'rgba(0, 255, 0, 0.8)';
    
    // Check if this body part has an issue
    for (const feedback of feedbackMessages) {
        if (feedback.bodyPart === bodyPart) {
            // Problem area - set to red
            color = 'rgba(255, 0, 0, 0.8)';
            break;
        }
    }
    
    return color;
}

// Process squat exercise
function processSquats(landmarks) {
    // Clear previous feedback
    feedbackMessages = [];
    
    // Get relevant landmarks
    const leftShoulder = landmarks[11];
    const rightShoulder = landmarks[12];
    const leftHip = landmarks[23];
    const rightHip = landmarks[24];
    const leftKnee = landmarks[25];
    const rightKnee = landmarks[26];
    const leftAnkle = landmarks[27];
    const rightAnkle = landmarks[28];
    
    // Check if all necessary landmarks are visible
    if (
        leftShoulder.visibility < 0.5 || rightShoulder.visibility < 0.5 ||
        leftHip.visibility < 0.5 || rightHip.visibility < 0.5 ||
        leftKnee.visibility < 0.5 || rightKnee.visibility < 0.5 ||
        leftAnkle.visibility < 0.5 || rightAnkle.visibility < 0.5
    ) {
        exerciseStatusElement.textContent = 'Cannot detect body clearly';
        return;
    }
    
    // Calculate mid points
    const midShoulder = getMidpoint(leftShoulder, rightShoulder);
    const midHip = getMidpoint(leftHip, rightHip);
    const midKnee = getMidpoint(leftKnee, rightKnee);
    const midAnkle = getMidpoint(leftAnkle, rightAnkle);
    
    // Calculate angles
    const hipKneeAngle = calculateAngle(midHip, midKnee, midAnkle);
    const backAngle = calculateVerticalAngle(midShoulder, midHip);
    
    // Calculate knee position relative to ankle
    const kneeAnkleXDiff = midKnee.x - midAnkle.x;
    const hipAnkleXDist = Math.abs(midHip.x - midAnkle.x);
    const kneeForwardPercentage = (kneeAnkleXDiff / hipAnkleXDist) * 100;
    
    // Determine exercise phase
    if (exercisePhase === 'waiting' || exercisePhase === 'ascent') {
        if (hipKneeAngle < exerciseParams.squats.hipKneeAngleThreshold) {
            // Person is in squat position
            exercisePhase = 'descent';
            exerciseStatusElement.textContent = 'Squat Down';
        }
    } else if (exercisePhase === 'descent') {
        if (hipKneeAngle > exerciseParams.squats.hipKneeAngleThreshold + 10) {
            // Person has returned to standing position
            exercisePhase = 'ascent';
            exerciseStatusElement.textContent = 'Stand Up';
            repCount++;
            repCounterElement.textContent = repCount.toString();
        }
    }
    
    // Check form issues
    // 1. Back angle too forward
    if (backAngle > exerciseParams.squats.backAngleThreshold) {
        feedbackMessages.push({
            bodyPart: 'torso',
            message: 'Keep your back straighter'
        });
    }
    
    // 2. Knees going too far forward over toes
    if (kneeForwardPercentage > exerciseParams.squats.kneeForwardThreshold) {
        feedbackMessages.push({
            bodyPart: 'knees',
            message: 'Knees too far forward over toes'
        });
    }
    
    // 3. Not squatting deep enough (in descent phase)
    if (exercisePhase === 'descent' && hipKneeAngle > exerciseParams.squats.hipKneeAngleThreshold) {
        feedbackMessages.push({
            bodyPart: 'hips',
            message: 'Squat deeper - bend your knees more'
        });
    }
}

// Process push-up exercise
function processPushups(landmarks) {
    // Clear previous feedback
    feedbackMessages = [];
    
    // Get relevant landmarks
    const leftShoulder = landmarks[11];
    const rightShoulder = landmarks[12];
    const leftElbow = landmarks[13];
    const rightElbow = landmarks[14];
    const leftWrist = landmarks[15];
    const rightWrist = landmarks[16];
    const leftHip = landmarks[23];
    const rightHip = landmarks[24];
    const leftAnkle = landmarks[27];
    const rightAnkle = landmarks[28];
    
    // Check if all necessary landmarks are visible
    if (
        leftShoulder.visibility < 0.5 || rightShoulder.visibility < 0.5 ||
        leftElbow.visibility < 0.5 || rightElbow.visibility < 0.5 ||
        leftWrist.visibility < 0.5 || rightWrist.visibility < 0.5 ||
        leftHip.visibility < 0.5 || rightHip.visibility < 0.5 ||
        leftAnkle.visibility < 0.5 || rightAnkle.visibility < 0.5
    ) {
        exerciseStatusElement.textContent = 'Cannot detect body clearly';
        return;
    }
    
    // Calculate mid points
    const midShoulder = getMidpoint(leftShoulder, rightShoulder);
    const midElbow = getMidpoint(leftElbow, rightElbow);
    const midWrist = getMidpoint(leftWrist, rightWrist);
    const midHip = getMidpoint(leftHip, rightHip);
    const midAnkle = getMidpoint(leftAnkle, rightAnkle);
    
    // Calculate angles
    const elbowAngle = calculateAngle(midShoulder, midElbow, midWrist);
    const backAngle = calculateHorizontalAngle(midShoulder, midAnkle);
    
    // Calculate shoulder height relative to arm length
    const armLength = calculateDistance(midShoulder, midWrist);
    const shoulderHeight = midShoulder.y;
    const loweredRatio = shoulderHeight / armLength;
    
    // Determine exercise phase
    if (exercisePhase === 'waiting' || exercisePhase === 'up') {
        if (elbowAngle < exerciseParams.pushups.elbowAngleBottomThreshold + 10) {
            // Person is in down push-up position
            exercisePhase = 'down';
            exerciseStatusElement.textContent = 'Push-Up Bottom';
        }
    } else if (exercisePhase === 'down') {
        if (elbowAngle > exerciseParams.pushups.elbowAngleTopThreshold - 10) {
            // Person has returned to up position
            exercisePhase = 'up';
            exerciseStatusElement.textContent = 'Push-Up Top';
            repCount++;
            repCounterElement.textContent = repCount.toString();
        }
    }
    
    // Check form issues
    // 1. Elbow angle at bottom position
    if (exercisePhase === 'down' && elbowAngle > exerciseParams.pushups.elbowAngleBottomThreshold) {
        feedbackMessages.push({
            bodyPart: 'elbows',
            message: 'Lower your chest more - bend elbows to 90°'
        });
    }
    
    // 2. Back not straight (sagging or piking)
    if (Math.abs(backAngle) > exerciseParams.pushups.backStraightThreshold) {
        feedbackMessages.push({
            bodyPart: 'torso',
            message: backAngle > 0 ? 'Back sagging - tighten core' : 'Hips too high - flatten back'
        });
    }
    
    // 3. Not extending arms fully at top
    if (exercisePhase === 'up' && elbowAngle < exerciseParams.pushups.elbowAngleTopThreshold) {
        feedbackMessages.push({
            bodyPart: 'arms',
            message: 'Extend arms fully at top position'
        });
    }
    
    // 4. Not lowering chest enough
    if (exercisePhase === 'down' && loweredRatio < exerciseParams.pushups.minLoweringDepth) {
        feedbackMessages.push({
            bodyPart: 'shoulders',
            message: 'Lower your chest closer to the ground'
        });
    }
}

// Update the feedback UI
function updateFeedbackUI() {
    if (feedbackMessages.length === 0) {
        feedbackTextElement.textContent = 'Good form! Keep going.';
    } else {
        // Show the first feedback message
        feedbackTextElement.textContent = feedbackMessages[0].message;
    }
}

// Update 3D annotations based on feedback
function updateAnnotations(landmarks) {
    // Clear previous annotations
    clearAnnotations();
    
    // Create new annotations based on feedback
    feedbackMessages.forEach(feedback => {
        const landmark = getLandmarkForBodyPart(landmarks, feedback.bodyPart);
        if (landmark) {
            // Create a text sprite for feedback
            const annotation = createTextAnnotation(
                landmark.x * 2 - 1, 
                -landmark.y * 2 + 1, 
                0.5,
                feedback.message
            );
            scene.add(annotation);
            annotations.push(annotation);
        }
    });
    
    // Update the render
    renderer.render(scene, camera3D);
}

// Get a representative landmark for a body part
function getLandmarkForBodyPart(landmarks, bodyPart) {
    switch (bodyPart) {
        case 'head':
            return landmarks[0]; // Nose
        case 'shoulders':
            return getMidpoint(landmarks[11], landmarks[12]); // Mid shoulders
        case 'arms':
            return getMidpoint(landmarks[13], landmarks[14]); // Mid upper arms
        case 'elbows':
            return getMidpoint(landmarks[15], landmarks[16]); // Mid elbows
        case 'hands':
            return getMidpoint(landmarks[17], landmarks[18]); // Mid wrists
        case 'torso':
            return getMidpoint(
                getMidpoint(landmarks[11], landmarks[12]), 
                getMidpoint(landmarks[23], landmarks[24])
            ); // Mid torso
        case 'hips':
            return getMidpoint(landmarks[23], landmarks[24]); // Mid hips
        case 'knees':
            return getMidpoint(landmarks[25], landmarks[26]); // Mid knees
        case 'feet':
            return getMidpoint(landmarks[27], landmarks[28]); // Mid ankles
        default:
            return landmarks[0]; // Default to nose
    }
}

// Create a text annotation in 3D space
function createTextAnnotation(x, y, z, message) {
    // Create a canvas for the text
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    canvas.width = 256;
    canvas.height = 128;
    
    // Set background
    context.fillStyle = 'rgba(0, 0, 0, 0.7)';
    context.fillRect(0, 0, canvas.width, canvas.height);
    
    // Draw border
    context.strokeStyle = 'rgba(255, 0, 0, 0.8)';
    context.lineWidth = 4;
    context.strokeRect(0, 0, canvas.width, canvas.height);
    
    // Draw text
    context.fillStyle = 'white';
    context.font = '24px Arial';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    
    // Handle multiline text
    const words = message.split(' ');
    let line = '';
    let lines = [];
    const maxWidth = canvas.width - 20;
    
    words.forEach(word => {
        const testLine = line + word + ' ';
        const metrics = context.measureText(testLine);
        
        if (metrics.width > maxWidth && line !== '') {
            lines.push(line);
            line = word + ' ';
        } else {
            line = testLine;
        }
    });
    
    lines.push(line);
    
    const lineHeight = 28;
    const startY = canvas.height / 2 - (lines.length - 1) * lineHeight / 2;
    
    lines.forEach((line, i) => {
        context.fillText(line, canvas.width / 2, startY + i * lineHeight);
    });
    
    // Create texture from canvas
    const texture = new THREE.CanvasTexture(canvas);
    
    // Create sprite material
    const material = new THREE.SpriteMaterial({ 
        map: texture,
        transparent: true,
        depthTest: false
    });
    
    // Create sprite
    const sprite = new THREE.Sprite(material);
    sprite.position.set(x, y, z);
    sprite.scale.set(2, 1, 1);
    
    return sprite;
}

// Clear all annotations from the scene
function clearAnnotations() {
    annotations.forEach(annotation => {
        scene.remove(annotation);
        if (annotation.material && annotation.material.map) {
            annotation.material.map.dispose();
            annotation.material.dispose();
        }
    });
    
    annotations = [];
    renderer.render(scene, camera3D);
}

// Helper Functions

// Calculate the midpoint between two points
function getMidpoint(p1, p2) {
    return {
        x: (p1.x + p2.x) / 2,
        y: (p1.y + p2.y) / 2,
        z: (p1.z + p2.z) / 2,
        visibility: Math.min(p1.visibility, p2.visibility)
    };
}

// Calculate the angle between three points in degrees
function calculateAngle(p1, p2, p3) {
    // Convert to 2D vectors
    const v1 = {
        x: p1.x - p2.x,
        y: p1.y - p2.y
    };
    
    const v2 = {
        x: p3.x - p2.x,
        y: p3.y - p2.y
    };
    
    // Calculate the angle using dot product
    const dotProduct = v1.x * v2.x + v1.y * v2.y;
    const v1Magnitude = Math.sqrt(v1.x * v1.x + v1.y * v1.y);
    const v2Magnitude = Math.sqrt(v2.x * v2.x + v2.y * v2.y);
    
    // Avoid division by zero
    if (v1Magnitude === 0 || v2Magnitude === 0) return 0;
    
    let angle = Math.acos(dotProduct / (v1Magnitude * v2Magnitude));
    
    // Convert to degrees
    angle = angle * 180 / Math.PI;
    
    return angle;
}

// Calculate angle with vertical axis
function calculateVerticalAngle(top, bottom) {
    // Calculate the angle with the vertical axis
    const dy = bottom.y - top.y;
    const dx = bottom.x - top.x;
    
    // Calculate the angle in radians
    let angle = Math.atan2(dx, dy);
    
    // Convert to degrees
    angle = Math.abs(angle * 180 / Math.PI);
    
    return angle;
}

// Calculate angle with horizontal axis
function calculateHorizontalAngle(p1, p2) {
    // Calculate the angle with the horizontal axis
    const dy = p2.y - p1.y;
    const dx = p2.x - p1.x;
    
    // Calculate the angle in radians
    let angle = Math.atan2(dy, dx);
    
    // Convert to degrees
    angle = angle * 180 / Math.PI;
    
    return angle;
}

// Calculate distance between two points
function calculateDistance(p1, p2) {
    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;
    
    return Math.sqrt(dx * dx + dy * dy);
}

// Initialize the app when the DOM is loaded
document.addEventListener('DOMContentLoaded', init);
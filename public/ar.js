import * as THREE from "/vendor/three.module.js";
import { createModel } from "/models.js";

const maxPlacedObjects = 100;
const placementTargetRange = 3;

export async function enterAR({
  overlay,
  prompt,
  exitButton,
  mode = "immersive",
  contributions = null,
  trackedImage = null,
  markerWarning = null,
  catalog,
  modelIndex = 0,
  availableModelIndexes = null,
  onObjectsChange = () => {},
  onExit = () => {},
  onGuideMessage = () => {},
}) {
  const usingWebXR = mode === "immersive";
  const isShowcaseMode = Array.isArray(contributions);
  const showcaseCanUseMarker = isShowcaseMode
    && contributions.filter((entry) => entry.objects.length > 0)
      .every((entry) => entry.placementSpace === "room-marker");
  const overlayParent = overlay.parentElement;
  const overlayNextSibling = overlay.nextSibling;
  if (!Array.isArray(catalog) || !Number.isInteger(modelIndex) || !catalog[modelIndex]) {
    throw new Error("The selected 3D model is unavailable. Reload the page and try again.");
  }
  const selectableModelIndexes = Array.isArray(availableModelIndexes) && !isShowcaseMode
    ? [...new Set(availableModelIndexes)]
    : catalog.map((_, index) => index);
  if (
    !selectableModelIndexes.length
    || selectableModelIndexes.some((index) => !Number.isInteger(index) || !catalog[index])
    || !selectableModelIndexes.includes(modelIndex)
  ) {
    throw new Error("Your model selection is unavailable. Rejoin the room and try again.");
  }
  const catalogElement = overlay.querySelector("#ar-catalog");
  catalogElement.replaceChildren();
  const catalogGroups = new Map();
  const catalogButtons = selectableModelIndexes.map((index) => {
    const model = catalog[index];
    let items = catalogGroups.get(model.category);
    if (!items) {
      const group = document.createElement("div");
      const heading = document.createElement("span");
      items = document.createElement("div");
      group.className = "ar-catalog-group";
      heading.className = "ar-catalog-heading";
      heading.textContent = model.category;
      items.className = "ar-catalog-items";
      group.append(heading, items);
      catalogElement.append(group);
      catalogGroups.set(model.category, items);
    }
    const button = document.createElement("button");
    const icon = document.createElement("span");
    const name = document.createElement("span");
    button.className = "ar-item";
    button.type = "button";
    button.setAttribute("aria-label", `Select ${model.name} from ${model.category}`);
    button.setAttribute("aria-pressed", String(index === modelIndex));
    button.classList.toggle("is-selected", index === modelIndex);
    button.dataset.modelIndex = String(index);
    icon.className = "ar-item-shape";
    icon.textContent = model.icon || model.category.slice(0, 2);
    icon.setAttribute("aria-hidden", "true");
    icon.dataset.category = model.category;
    name.className = "ar-item-name";
    name.textContent = model.name;
    button.append(icon, name);
    items.append(button);
    return button;
  });
  let sessionRequest;
  let markerTrackingUnavailable = false;
  let cameraStream;
  let cameraVideo;

  if (usingWebXR) {
    if (!navigator.xr) {
      const browserHint = /Android/i.test(navigator.userAgent)
        ? " On Android, immersive WebXR generally requires Chrome."
        : "";
      throw new Error(`This browser does not expose WebXR immersive AR. Open the game in a compatible immersive browser, then allow camera and motion access.${browserHint}`);
    }
    try {
      overlay.hidden = false;
      overlay.classList.add("is-active");
      document.body.append(overlay);
      const sessionOptions = {
        requiredFeatures: ["dom-overlay"],
        optionalFeatures: trackedImage
          ? ["hit-test", "light-estimation", "image-tracking"]
          : ["hit-test", "light-estimation"],
        domOverlay: { root: overlay },
      };
      if (trackedImage?.image && Number.isFinite(trackedImage.widthInMeters)) {
        sessionOptions.trackedImages = [{
          image: trackedImage.image,
          widthInMeters: trackedImage.widthInMeters,
        }];
      }
      sessionRequest = (async () => {
        try {
          return await navigator.xr.requestSession("immersive-ar", sessionOptions);
        } catch (error) {
          if (!trackedImage?.image || !["NotSupportedError", "TypeError"].includes(error?.name)) {
            throw error;
          }
          markerTrackingUnavailable = true;
          console.warn("Starting immersive AR without optional QR image tracking:", error);
          return navigator.xr.requestSession("immersive-ar", {
            requiredFeatures: ["dom-overlay"],
            optionalFeatures: ["hit-test", "light-estimation"],
            domOverlay: { root: overlay },
          });
        }
      })();
    } catch (error) {
      overlay.hidden = true;
      overlay.classList.remove("is-active");
      overlayParent?.insertBefore(overlay, overlayNextSibling);
      console.error("Could not request an immersive AR session:", error);
      throw immersiveSessionError(error);
    }
  } else {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error("Camera access requires HTTPS and a browser that supports camera video.");
    }
    try {
      cameraStream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: "environment" } },
      });
      cameraVideo = document.createElement("video");
      cameraVideo.className = "ar-camera";
      cameraVideo.autoplay = true;
      cameraVideo.muted = true;
      cameraVideo.playsInline = true;
      cameraVideo.srcObject = cameraStream;
      await cameraVideo.play();
    } catch (error) {
      cameraStream?.getTracks().forEach((track) => track.stop());
      throwCameraError(error);
    }
  }
  const renderer = new THREE.WebGLRenderer({
    alpha: true,
    antialias: true,
    premultipliedAlpha: false,
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setClearColor(0x000000, 0);
  renderer.setClearAlpha(0);
  renderer.xr.enabled = usingWebXR;
  renderer.xr.setReferenceSpaceType("local");
  renderer.domElement.className = "ar-canvas";
  renderer.domElement.setAttribute("aria-hidden", "true");

  const scene = new THREE.Scene();
  scene.background = null;
  const roomMarkerRoot = new THREE.Group();
  if (trackedImage) scene.add(roomMarkerRoot);
  const camera = new THREE.PerspectiveCamera(
    70,
    window.innerWidth / window.innerHeight,
    0.01,
    20,
  );
  scene.add(new THREE.HemisphereLight(0xffffff, 0xbbbbff, 1));

  const reticle = new THREE.Mesh(
    new THREE.RingGeometry(0.15, 0.2, 32).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide }),
  );
  reticle.matrixAutoUpdate = false;
  reticle.visible = false;
  scene.add(reticle);

  const controller = renderer.xr.getController(0);
  scene.add(controller);

  const placedObjects = new Set();
  const placementControls = overlay.querySelector("#ar-placement-controls");
  const addButton = overlay.querySelector("#add-ar-object");
  const placementScaleSlider = overlay.querySelector("#placement-scale-slider");
  const placementScaleValue = overlay.querySelector("#placement-scale-value");
  const editControls = overlay.querySelector("#ar-edit-controls");
  const scaleSlider = overlay.querySelector("#scale-ar-object-slider");
  const scaleValue = overlay.querySelector("#scale-ar-object-value");
  const moveButton = overlay.querySelector("#move-ar-object");
  const rotateButton = overlay.querySelector("#rotate-ar-object");
  const scaleButton = overlay.querySelector("#scale-ar-object");
  const axisControls = overlay.querySelector("#ar-axis-controls");
  const axisButtons = Array.from(axisControls.querySelectorAll("[data-axis]"));
  const freeAxisButton = axisButtons.find((button) => button.dataset.axis === "free");
  const scaleControlSet = overlay.querySelector("#scale-control-set");
  const rotationControlSet = overlay.querySelector("#rotation-control-set");
  const rotationAxisLabel = overlay.querySelector("#rotation-axis-label");
  const rotateSlider = overlay.querySelector("#rotate-ar-object-slider");
  const rotateValue = overlay.querySelector("#rotate-ar-object-value");
  const resetButton = overlay.querySelector("#reset-ar-object");
  const deleteButton = overlay.querySelector("#delete-ar-object");
  const finishEditButton = overlay.querySelector("#finish-ar-edit");
  const controlsHint = overlay.querySelector("#ar-controls-hint");
  const promptElement = overlay.querySelector("#ar-prompt");
  const raycaster = new THREE.Raycaster();
  const placementRaycaster = new THREE.Raycaster();
  const dragPlane = new THREE.Plane();
  const dragOffset = new THREE.Vector3();
  const selectedBounds = new THREE.Box3();
  const targetBounds = new THREE.Box3();
  const cameraDirection = new THREE.Vector3();
  const placementViewPosition = new THREE.Vector3();
  const placementViewDirection = new THREE.Vector3();
  const placementViewQuaternion = new THREE.Quaternion();
  const placementViewScale = new THREE.Vector3();
  const placementReticlePosition = new THREE.Vector3();
  const placementReticleQuaternion = new THREE.Quaternion();
  const placementReticleScale = new THREE.Vector3();
  const collisionNormal = new THREE.Vector3();
  const normalMatrix = new THREE.Matrix3();
  const intersection = new THREE.Vector3();
  let selectionBox = null;
  let showcaseGroup = null;
  let saveTimer = null;
  let selectedModelIndex = modelIndex;
  let selectedObject = null;
  let transformMode = "move";
  let axisMode = "free";
  let creatingObject = false;
  let hitTestSource = null;
  let hasXRViewerPose = false;
  let session = null;
  let xrReferenceSpace = null;
  const xrViewerTransform = new THREE.Matrix4();
  const showcasePosition = new THREE.Vector3();
  const showcaseGroundPosition = new THREE.Vector3();
  const showcaseRotation = new THREE.Quaternion();
  const showcaseScale = new THREE.Vector3();
  const showcaseForward = new THREE.Vector3();
  const showcaseUp = new THREE.Vector3(0, 1, 0);
  const showcaseForwardAxis = new THREE.Vector3(0, 0, -1);
  const roomMarkerScale = new THREE.Vector3();
  let hasShowcaseGroundPosition = false;
  let showcaseTrackingStartedAt = null;
  let placementOrigin = null;
  let hasTrackedRoomMarker = false;
  let placementScale = 1;
  let dragging = false;
  let dragOperation = "move";
  let dragStartRotation = 0;
  let dragStartRotationDegrees = 0;
  const dragStartPosition = new THREE.Vector3();
  const dragStartIntersection = new THREE.Vector3();
  const dragAxis = new THREE.Vector3();
  let pointerStartX = 0;
  let closed = false;
  let isActive = false;
  let exitNotified = false;

  function setSelectedObject(object) {
    if (selectedObject !== object) {
      transformMode = "move";
      axisMode = "free";
    }
    selectedObject = object;
    if (selectionBox) {
      if (selectedObject) {
        selectionBox.setFromObject(selectedObject);
        selectionBox.updateMatrixWorld(true);
        if (!selectionBox.parent) scene.add(selectionBox);
      } else {
        scene.remove(selectionBox);
      }
    } else if (selectedObject) {
      selectionBox = new THREE.BoxHelper(selectedObject, 0xff684d);
      selectionBox.material.depthTest = false;
      selectionBox.material.transparent = true;
      selectionBox.material.opacity = 0.95;
      selectionBox.renderOrder = 10;
      scene.add(selectionBox);
    }
    overlay.classList.toggle("has-selection", Boolean(selectedObject));
    updateEditControls();
    if (selectedObject) {
      controlsHint.textContent = "Selected model: choose Move, Rotate, or Scale.";
    } else if (selectedModelIndex === null) {
      controlsHint.textContent = "Choose a model and tap Place.";
    } else {
      controlsHint.textContent = `Selected ${catalog[selectedModelIndex].name}. Aim at a surface and tap Place.`;
    }
  }

  function updateEditControls() {
    const hasSelection = Boolean(selectedObject);
    placementControls.hidden = hasSelection;
    addButton.disabled = selectedModelIndex === null || creatingObject;
    editControls.hidden = !hasSelection;
    moveButton.disabled = !hasSelection;
    rotateButton.disabled = !hasSelection;
    scaleButton.disabled = !hasSelection;
    resetButton.disabled = !hasSelection;
    deleteButton.disabled = !hasSelection;
    scaleSlider.disabled = !hasSelection || transformMode !== "scale";
    rotateSlider.disabled = !hasSelection || transformMode !== "rotate";
    finishEditButton.disabled = !hasSelection;
    axisControls.hidden = !hasSelection || transformMode === "scale";
    freeAxisButton.hidden = transformMode === "rotate";
    scaleControlSet.hidden = !hasSelection || transformMode !== "scale";
    rotationControlSet.hidden = !hasSelection || transformMode !== "rotate";
    const rotationAxis = axisMode === "free" ? "y" : axisMode;
    rotationAxisLabel.textContent = rotationAxis.toUpperCase();
    if (hasSelection) {
      const scalePercent = Math.round(
        (selectedObject.userData.arScale / selectedObject.userData.arBaseScale) * 100,
      );
      scaleSlider.value = String(scalePercent);
      scaleValue.value = `${scalePercent}%`;
      rotateSlider.value = String(
        Math.round(selectedObject.userData.arRotationDegreesByAxis?.[rotationAxis] || 0),
      );
      rotateValue.value = `${rotateSlider.value}°`;
    }
    for (const button of [moveButton, rotateButton, scaleButton]) {
      const active = hasSelection && button.dataset.mode === transformMode;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-pressed", String(active));
    }
    for (const button of axisButtons) {
      const active = button.dataset.axis === axisMode;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-pressed", String(active));
    }
  }

  function notifyExit() {
    if (!isActive || exitNotified) return;
    exitNotified = true;
    onExit();
  }

  function selectModel(index) {
    if (selectedObject) {
      controlsHint.textContent = "Finish editing the selected model before choosing another.";
      return;
    }
    if (!catalog[index]) return;
    selectedModelIndex = index;
    for (const button of catalogButtons) {
      const selected = Number(button.dataset.modelIndex) === index;
      button.classList.toggle("is-selected", selected);
      button.setAttribute("aria-pressed", String(selected));
    }
    updateEditControls();
    controlsHint.textContent = `Selected ${catalog[index].name}. Aim at a surface and tap Place.`;
  }

  async function placeSelected(transform, targetHit = null) {
    const matrix = transform.clone();
    const index = selectedModelIndex;
    try {
      if (closed || (usingWebXR && session?.ended)) return;
      if (index === null || selectedObject) return;
      if (placedObjects.size >= maxPlacedObjects) {
        controlsHint.textContent = `You can place up to ${maxPlacedObjects} models in one round.`;
        return;
      }
      creatingObject = true;
      updateEditControls();
      controlsHint.textContent = `Loading ${catalog[index].name}…`;
      const object = await createModel(index, catalog);
      if (closed || (usingWebXR && session?.ended)) return;
      const position = new THREE.Vector3();
      const quaternion = new THREE.Quaternion();
      const hitScale = new THREE.Vector3();
      matrix.decompose(position, quaternion, hitScale);
      if (!hasTrackedRoomMarker && !placementOrigin) {
        placementOrigin = {
          position: position.clone(),
          quaternion: quaternion.clone(),
        };
      }
      if (targetHit) {
        position.x = targetHit.point.x;
        position.z = targetHit.point.z;
      }
      object.position.copy(position);
      object.quaternion.copy(quaternion);
      object.userData.arScale = placementScale;
      object.userData.arBaseScale = 1;
      object.userData.arInitialScale = placementScale;
      object.userData.arModelIndex = index;
      object.userData.arRotationDegreesByAxis = { x: 0, y: 0, z: 0 };
      object.scale.setScalar(placementScale);
      if (targetHit) snapToPlacedObject(object, position, targetHit.object, targetHit.point.y);
      object.userData.arInitialTransform = {
        position: object.position.clone(),
        quaternion: quaternion.clone(),
        scale: object.scale.clone(),
      };
      object.traverse((part) => {
        if (part.isMesh) part.userData.arObject = object;
      });
      scene.add(object);
      placedObjects.add(object);
      scheduleObjectSave();
      controlsHint.textContent = "Model placed. Select it to edit, or choose another model.";
      if (placedObjects.size === 1) {
        onGuideMessage("Nice one! Add more, or tap a piece to tweak it.");
      }
    } catch (error) {
      console.error(`Could not place ${catalog[index].name}:`, error);
      controlsHint.textContent = `Could not load ${catalog[index].name}. Check your connection and try again.`;
    } finally {
      creatingObject = false;
      updateEditControls();
    }
  }

  function getXRRay() {
    raycaster.setFromXRController(controller);
    return raycaster;
  }

  function getEditableObjects() {
    return Array.from(placedObjects);
  }

  function snapToPlacedObject(object, position, target, targetHeight) {
    if (!target || !placedObjects.has(target)) return false;
    targetBounds.setFromObject(target);
    object.position.copy(position);
    object.updateMatrixWorld(true);
    selectedBounds.setFromObject(object);
    const overlapsTarget =
      selectedBounds.max.x > targetBounds.min.x
      && selectedBounds.min.x < targetBounds.max.x
      && selectedBounds.max.z > targetBounds.min.z
      && selectedBounds.min.z < targetBounds.max.z;
    if (!overlapsTarget) return false;
    object.position.y += targetHeight - selectedBounds.min.y;
    return true;
  }

  function getPlacementTarget() {
    if (!placedObjects.size || (usingWebXR && !hasXRViewerPose)) return null;
    if (usingWebXR) {
      placementViewDirection.set(0, 0, -1).applyQuaternion(placementViewQuaternion);
    } else {
      camera.getWorldPosition(placementViewPosition);
      camera.getWorldDirection(placementViewDirection);
    }
    placementRaycaster.set(placementViewPosition, placementViewDirection);
    placementRaycaster.near = 0;
    placementRaycaster.far = placementTargetRange;
    const intersections = placementRaycaster.intersectObjects(Array.from(placedObjects), true);
    if (!intersections.length) return null;
    const hit = intersections[0];
    if (!hit.face) return null;
    collisionNormal.copy(hit.face.normal)
      .applyNormalMatrix(normalMatrix.getNormalMatrix(hit.object.matrixWorld));
    if (collisionNormal.y < 0.5) return null;
    const object = hit.object.userData.arObject;
    return object ? { object, point: hit.point.clone() } : null;
  }

  function snapDraggedObject(ray) {
    const targets = Array.from(placedObjects).filter((object) => object !== selectedObject);
    const hits = ray.intersectObjects(targets, true);
    if (!hits.length) return false;
    if (!hits[0].face) return false;
    collisionNormal.copy(hits[0].face.normal)
      .applyNormalMatrix(normalMatrix.getNormalMatrix(hits[0].object.matrixWorld));
    if (collisionNormal.y < 0.5) return false;
    const target = hits[0].object.userData.arObject;
    if (!target) return false;
    selectedObject.position.x = hits[0].point.x;
    selectedObject.position.z = hits[0].point.z;
    targetBounds.setFromObject(target);
    selectedBounds.setFromObject(selectedObject);
    const overlapsTarget =
      selectedBounds.max.x > targetBounds.min.x
      && selectedBounds.min.x < targetBounds.max.x
      && selectedBounds.max.z > targetBounds.min.z
      && selectedBounds.min.z < targetBounds.max.z;
    if (!overlapsTarget) return false;
    selectedObject.position.y += hits[0].point.y - selectedBounds.min.y;
    return true;
  }

  function startObjectDrag(ray) {
    const hits = ray.intersectObjects(getEditableObjects(), true);
    if (!hits.length) return false;
    const hitObject = hits[0].object.userData.arObject;
    if (!hitObject) return false;
    if (selectedObject !== hitObject) {
      setSelectedObject(hitObject);
      return true;
    }
    if (transformMode === "scale") return true;
    dragging = true;
    dragOperation = transformMode;
    if (dragOperation === "rotate") {
      dragStartRotation = Math.atan2(ray.ray.direction.x, -ray.ray.direction.z);
      const rotationAxis = axisMode === "free" ? "y" : axisMode;
      dragStartRotationDegrees =
        selectedObject.userData.arRotationDegreesByAxis?.[rotationAxis] || 0;
    } else {
      dragStartPosition.copy(selectedObject.position);
      if (axisMode === "free") {
        dragAxis.set(0, 0, 0);
        dragPlane.setFromNormalAndCoplanarPoint(ray.ray.direction, selectedObject.position);
      } else {
        dragAxis.set(
          axisMode === "x" ? 1 : 0,
          axisMode === "y" ? 1 : 0,
          axisMode === "z" ? 1 : 0,
        );
        const planeNormal = ray.ray.direction.clone()
          .addScaledVector(dragAxis, -ray.ray.direction.dot(dragAxis));
        if (planeNormal.lengthSq() < 0.0001) {
          planeNormal.set(1, 0, 0).cross(dragAxis);
          if (planeNormal.lengthSq() < 0.0001) planeNormal.set(0, 0, 1);
        }
        dragPlane.setFromNormalAndCoplanarPoint(planeNormal.normalize(), selectedObject.position);
      }
      if (ray.ray.intersectPlane(dragPlane, intersection)) {
        if (axisMode === "free") dragOffset.copy(selectedObject.position).sub(intersection);
        else dragStartIntersection.copy(intersection);
      }
    }
    return true;
  }

  function startXRDrag() {
    if (isShowcaseMode) return;
    startObjectDrag(getXRRay());
  }

  function getScreenRay(event) {
    const bounds = renderer.domElement.getBoundingClientRect();
    const pointer = new THREE.Vector2(
      ((event.clientX - bounds.left) / bounds.width) * 2 - 1,
      -((event.clientY - bounds.top) / bounds.height) * 2 + 1,
    );
    camera.aspect = bounds.width / bounds.height;
    camera.updateProjectionMatrix();
    raycaster.setFromCamera(pointer, camera);
    return raycaster;
  }

  function handlePreviewPointerDown(event) {
    if (event.target !== renderer.domElement) return;
    event.preventDefault();
    renderer.domElement.setPointerCapture(event.pointerId);
    const ray = getScreenRay(event);
    pointerStartX = event.clientX;
    startObjectDrag(ray);
  }

  function updateDrag() {
    if (!dragging || !selectedObject) return;
    getXRRay();
    if (dragOperation === "rotate") {
      rotateFromRay(raycaster.ray.direction);
    } else if (raycaster.ray.intersectPlane(dragPlane, intersection)) {
      if (axisMode === "free") {
        if (snapDraggedObject(raycaster)) return;
        selectedObject.position.copy(intersection).add(dragOffset);
      } else {
        selectedObject.position.copy(dragStartPosition).addScaledVector(
          dragAxis,
          intersection.clone().sub(dragStartIntersection).dot(dragAxis),
        );
      }
    }
  }

  function updatePreviewDrag(event) {
    if (!dragging || !selectedObject) return;
    if (dragOperation === "rotate") {
      const rotationDelta = (event.clientX - pointerStartX) * 0.01;
      rotateSelected(rotationDelta);
      pointerStartX = event.clientX;
      return;
    }
    const ray = getScreenRay(event);
    if (ray.ray.intersectPlane(dragPlane, intersection)) {
      if (axisMode === "free") {
        if (snapDraggedObject(ray)) return;
        selectedObject.position.copy(intersection).add(dragOffset);
      } else {
        selectedObject.position.copy(dragStartPosition).addScaledVector(
          dragAxis,
          intersection.clone().sub(dragStartIntersection).dot(dragAxis),
        );
      }
    }
  }

  function rotateSelected(angle) {
    if (!selectedObject || !Number.isFinite(angle)) return;
    const axis = axisMode === "free" ? "y" : axisMode;
    const currentDegrees = selectedObject.userData.arRotationDegreesByAxis?.[axis] || 0;
    setRotationAxisDegrees(axis, currentDegrees + THREE.MathUtils.radToDeg(angle));
  }

  function rotateFromRay(direction) {
    const currentRotation = Math.atan2(direction.x, -direction.z);
    const rotationDelta = Math.atan2(
      Math.sin(currentRotation - dragStartRotation),
      Math.cos(currentRotation - dragStartRotation),
    );
    const rotationAxis = axisMode === "free" ? "y" : axisMode;
    const rotationDegrees = dragStartRotationDegrees + THREE.MathUtils.radToDeg(rotationDelta);
    setRotationAxisDegrees(rotationAxis, rotationDegrees, false);
  }

  function setRotationAxisDegrees(axis, degrees, shouldSave = true) {
    if (!selectedObject || !Number.isFinite(degrees)) return;
    const normalizedDegrees = (degrees % 360 + 360) % 360;
    const initial = selectedObject.userData.arInitialTransform;
    if (!initial) return;
    const rotations = selectedObject.userData.arRotationDegreesByAxis;
    rotations[axis] = normalizedDegrees;
    const axisVectors = {
      x: new THREE.Vector3(1, 0, 0),
      y: new THREE.Vector3(0, 1, 0),
      z: new THREE.Vector3(0, 0, 1),
    };
    const combinedRotation = initial.quaternion.clone();
    for (const rotationAxis of ["x", "y", "z"]) {
      const axisRotation = new THREE.Quaternion().setFromAxisAngle(
        axisVectors[rotationAxis],
        THREE.MathUtils.degToRad(rotations[rotationAxis]),
      );
      combinedRotation.premultiply(axisRotation);
    }
    selectedObject.quaternion.copy(combinedRotation.normalize());
    updateEditControls();
    if (shouldSave) scheduleObjectSave();
  }

  function setScalePercent(percent) {
    if (!selectedObject || !Number.isFinite(percent)) return;
    const boundedPercent = THREE.MathUtils.clamp(percent, 35, 300);
    selectedObject.userData.arScale = selectedObject.userData.arBaseScale * (boundedPercent / 100);
    selectedObject.scale.setScalar(selectedObject.userData.arScale);
    scaleValue.value = `${Math.round(boundedPercent)}%`;
    scheduleObjectSave();
  }

  function resetSelectedObject() {
    if (!selectedObject) return;
    const initial = selectedObject.userData.arInitialTransform;
    if (!initial) {
      controlsHint.textContent = "This model's original placement is unavailable.";
      return;
    }
    selectedObject.position.copy(initial.position);
    selectedObject.quaternion.copy(initial.quaternion);
    selectedObject.scale.copy(initial.scale);
    selectedObject.userData.arScale = selectedObject.userData.arInitialScale;
    selectedObject.userData.arRotationDegreesByAxis = { x: 0, y: 0, z: 0 };
    transformMode = "move";
    axisMode = "free";
    updateEditControls();
    scheduleObjectSave();
    controlsHint.textContent = "Model reset to its original placement and size.";
  }

  function deleteSelectedObject() {
    if (!selectedObject) return;
    scene.remove(selectedObject);
    placedObjects.delete(selectedObject);
    if (!placedObjects.size) placementOrigin = null;
    scheduleObjectSave();
    setSelectedObject(null);
    controlsHint.textContent = "Model deleted. Choose another model from the bar.";
  }

  function finishEditing() {
    if (!selectedObject) return;
    scheduleObjectSave();
    setSelectedObject(null);
    controlsHint.textContent = "Changes saved. Choose a model and tap Place.";
  }

  function setTransformMode(mode) {
    if (!selectedObject) return;
    transformMode = mode;
    if (mode === "rotate" && axisMode === "free") axisMode = "y";
    updateEditControls();
    controlsHint.textContent = `${mode[0].toUpperCase()}${mode.slice(1)} mode selected.`;
  }

  function setAxisMode(axis) {
    if (!selectedObject) return;
    if (!["free", "x", "y", "z"].includes(axis)) return;
    axisMode = axis;
    updateEditControls();
    controlsHint.textContent = `${axis === "free" ? "Free" : axis.toUpperCase()} axis selected.`;
  }

  function serializePlacedObjects() {
    const usesRoomMarker = Boolean(trackedImage && hasTrackedRoomMarker);
    const originPosition = usesRoomMarker ? roomMarkerRoot.position : placementOrigin?.position;
    const originRotationInverse = usesRoomMarker
      ? roomMarkerRoot.quaternion.clone().invert()
      : placementOrigin?.quaternion.clone().invert();
    return Array.from(placedObjects, (object) => ({
      modelIndex: object.userData.arModelIndex,
      scale: object.userData.arScale / object.userData.arBaseScale,
      position: originPosition
        ? object.getWorldPosition(new THREE.Vector3()).sub(originPosition)
          .applyQuaternion(originRotationInverse)
          .toArray()
        : object.position.toArray(),
      quaternion: originRotationInverse
        ? originRotationInverse.clone().multiply(object.getWorldQuaternion(new THREE.Quaternion())).normalize().toArray()
        : object.quaternion.toArray(),
    }));
  }

  function currentPlacementSpace() {
    return trackedImage && hasTrackedRoomMarker ? "room-marker" : "player-origin";
  }

  function scheduleObjectSave() {
    if (isShowcaseMode) return;
    window.clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => {
      Promise.resolve(onObjectsChange(serializePlacedObjects(), currentPlacementSpace())).catch((error) => {
        console.error("Could not save the placed objects:", error);
        controlsHint.textContent = "Could not save your objects. Check your connection and try again.";
      });
    }, 400);
  }

  async function createShowcaseGroup() {
    const group = new THREE.Group();
    for (let playerIndex = 0; playerIndex < contributions.length; playerIndex += 1) {
      const contribution = contributions[playerIndex];
      const playerGroup = new THREE.Group();
      for (const [objectIndex, entry] of contribution.objects.entries()) {
        const object = await createModel(entry.modelIndex, catalog);
        object.scale.setScalar(entry.scale);
        if (Array.isArray(entry.position) && Array.isArray(entry.quaternion)) {
          object.position.fromArray(entry.position);
          object.quaternion.fromArray(entry.quaternion).normalize();
        } else {
          object.position.set(objectIndex * 1.25, 0, 0);
        }
        playerGroup.add(object);
      }
      playerGroup.updateMatrixWorld(true);
      const bounds = new THREE.Box3().setFromObject(playerGroup);
      if (!bounds.isEmpty() && contribution.placementSpace !== "room-marker") {
        const center = bounds.getCenter(new THREE.Vector3());
        playerGroup.position.set(
          -center.x,
          -bounds.min.y,
          -center.z,
        );
      }
      group.add(playerGroup);
    }
    return group;
  }

  function placeFromReticle() {
    if (selectedObject) return;
    if (selectedModelIndex === null) {
      controlsHint.textContent = "Choose a model from the bar before placing it.";
      return;
    }
    if (usingWebXR) {
      if (isShowcaseMode) return;
      const targetHit = getPlacementTarget();
      if (reticle.visible) {
        placeSelected(reticle.matrix, targetHit);
      } else if (targetHit) {
        targetBounds.setFromObject(targetHit.object);
        const position = targetHit.point.clone();
        position.y = targetHit.point.y;
        const transform = new THREE.Matrix4().compose(
          position,
          new THREE.Quaternion(),
          new THREE.Vector3(1, 1, 1),
        );
        placeSelected(transform, targetHit);
      } else if (!hitTestSource) {
        placeInFrontOfViewer(getPlacementTarget());
      } else {
        controlsHint.textContent = "Aim at a surface until the placement marker appears.";
      }
      return;
    }
    const position = camera.position.clone();
    camera.getWorldDirection(cameraDirection);
    position.addScaledVector(cameraDirection, 1.4);
    const transform = new THREE.Matrix4().compose(
      position,
      camera.quaternion,
      new THREE.Vector3(1, 1, 1),
    );
    placeSelected(transform, getPlacementTarget());
  }

  function placeInFrontOfViewer(targetHit = null) {
    if (!xrReferenceSpace) return;
    const transform = xrViewerTransform.clone().multiply(
      new THREE.Matrix4().makeTranslation(0, 0, -1.4),
    );
    placeSelected(transform, targetHit);
  }

  const onBeforeXRSelect = (event) => {
    event.preventDefault();
    event.stopPropagation();
  };
  const onModelSelect = (event) => {
    selectModel(Number(event.currentTarget.dataset.modelIndex));
  };
  const overlayControls = Array.from(overlay.querySelectorAll("button, input"));
  const onPlaceClick = () => placeFromReticle();
  const onFinishEdit = () => finishEditing();
  const onPlacementScaleInput = () => {
    placementScale = Number(placementScaleSlider.value) / 100;
    placementScaleValue.value = `${placementScaleSlider.value}%`;
  };
  const onScaleInput = () => setScalePercent(Number(scaleSlider.value));
  const onRotateInput = () => {
    const axis = axisMode === "free" ? "y" : axisMode;
    setRotationAxisDegrees(axis, Number(rotateSlider.value));
  };
  const onTransformModeClick = (event) => {
    setTransformMode(event.currentTarget.dataset.mode);
  };
  const onAxisClick = (event) => setAxisMode(event.currentTarget.dataset.axis);
  const onResetClick = () => resetSelectedObject();
  const onDeleteClick = () => deleteSelectedObject();
  const onEndDrag = () => {
    const wasDragging = dragging;
    dragging = false;
    if (wasDragging && selectedObject) scheduleObjectSave();
  };
  const onResize = () => {
    renderer.setSize(window.innerWidth, window.innerHeight);
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
  };

  promptElement.textContent = prompt;
  selectModel(modelIndex);
  overlay.classList.toggle("camera-preview", !usingWebXR);
  overlay.classList.toggle("ar-showcase-mode", isShowcaseMode);
  overlay.hidden = false;
  document.documentElement.classList.add("immersive-ar-active");
  if (cameraVideo) document.body.append(cameraVideo);
  document.body.append(renderer.domElement);

  for (const control of overlayControls) {
    control.addEventListener("beforexrselect", onBeforeXRSelect);
  }
  for (const button of catalogButtons) {
    button.addEventListener("click", onModelSelect);
  }
  addButton.addEventListener("click", onPlaceClick);
  placementScaleSlider.addEventListener("input", onPlacementScaleInput);
  finishEditButton.addEventListener("click", onFinishEdit);
  for (const button of [moveButton, rotateButton, scaleButton]) {
    button.addEventListener("click", onTransformModeClick);
  }
  for (const button of axisButtons) button.addEventListener("click", onAxisClick);
  scaleSlider.addEventListener("input", onScaleInput);
  rotateSlider.addEventListener("input", onRotateInput);
  resetButton.addEventListener("click", onResetClick);
  deleteButton.addEventListener("click", onDeleteClick);
  controller.addEventListener("selectstart", startXRDrag);
  controller.addEventListener("selectend", onEndDrag);
  window.addEventListener("resize", onResize);

  if (!usingWebXR) {
    renderer.domElement.style.pointerEvents = isShowcaseMode ? "none" : "auto";
    if (!isShowcaseMode) {
      renderer.domElement.addEventListener("pointerdown", handlePreviewPointerDown);
      renderer.domElement.addEventListener("pointermove", updatePreviewDrag);
      renderer.domElement.addEventListener("pointerup", onEndDrag);
      renderer.domElement.addEventListener("pointercancel", onEndDrag);
      controlsHint.textContent = "Camera preview only. Tap Place to add a model, then select it to edit. Placements will not track room surfaces.";
    }
  }

  const cleanup = () => {
    if (closed) return;
    closed = true;
    window.clearTimeout(saveTimer);
    Promise.resolve(onObjectsChange(serializePlacedObjects(), currentPlacementSpace())).catch((error) => {
      console.error("Could not save the placed objects:", error);
    });
    exitButton.removeEventListener("click", endSession);
    for (const control of overlayControls) {
      control.removeEventListener("beforexrselect", onBeforeXRSelect);
    }
    for (const button of catalogButtons) {
      button.removeEventListener("click", onModelSelect);
    }
    addButton.removeEventListener("click", onPlaceClick);
    placementScaleSlider.removeEventListener("input", onPlacementScaleInput);
    finishEditButton.removeEventListener("click", onFinishEdit);
    for (const button of [moveButton, rotateButton, scaleButton]) {
      button.removeEventListener("click", onTransformModeClick);
    }
    for (const button of axisButtons) button.removeEventListener("click", onAxisClick);
    scaleSlider.removeEventListener("input", onScaleInput);
    rotateSlider.removeEventListener("input", onRotateInput);
    resetButton.removeEventListener("click", onResetClick);
    deleteButton.removeEventListener("click", onDeleteClick);
    controller.removeEventListener("selectstart", startXRDrag);
    controller.removeEventListener("selectend", onEndDrag);
    renderer.domElement.removeEventListener("pointerdown", handlePreviewPointerDown);
    renderer.domElement.removeEventListener("pointermove", updatePreviewDrag);
    renderer.domElement.removeEventListener("pointerup", onEndDrag);
    renderer.domElement.removeEventListener("pointercancel", onEndDrag);
    window.removeEventListener("resize", onResize);
    hitTestSource?.cancel();
    session = null;
    overlay.classList.remove("is-active", "camera-preview", "has-selection");
    overlay.hidden = true;
    document.documentElement.classList.remove("immersive-ar-active");
    overlayParent?.insertBefore(overlay, overlayNextSibling);
    renderer.setAnimationLoop(null);
    renderer.dispose();
    renderer.domElement.remove();
    cameraVideo?.remove();
    cameraStream?.getTracks().forEach((track) => track.stop());
    const geometries = new Set();
    const materials = new Set();
    scene.traverse((part) => {
      if (!part.isMesh) return;
      geometries.add(part.geometry);
      for (const material of Array.isArray(part.material) ? part.material : [part.material]) {
        materials.add(material);
      }
    });
    geometries.forEach((geometry) => geometry.dispose());
    materials.forEach((material) => material.dispose());
  };

  async function endSession() {
    if (!session) {
      cleanup();
      notifyExit();
      return;
    }
    const finalSave = Promise.resolve(onObjectsChange(serializePlacedObjects(), currentPlacementSpace()));
    try {
      await session.end();
      await finalSave;
    } catch (error) {
      console.error("Could not cleanly end the immersive AR session:", error);
    } finally {
      cleanup();
      notifyExit();
    }
  }

  const onSessionEnded = () => {
    cleanup();
    notifyExit();
  };
  exitButton.addEventListener("click", endSession);

  if (usingWebXR) {
    try {
      session = await sessionRequest;
      if (!session.domOverlayState) {
        throw new Error("This XR browser started without DOM overlay support, so AR controls cannot be displayed. Try Chrome on Android or use camera preview.");
      }
      session.addEventListener("end", onSessionEnded, { once: true });
      await renderer.xr.setSession(session);
      if (
        trackedImage
        && session.enabledFeatures
        && !Array.from(session.enabledFeatures).includes("image-tracking")
      ) {
        markerTrackingUnavailable = true;
      }
      xrReferenceSpace = renderer.xr.getReferenceSpace();
      const viewerSpace = await session.requestReferenceSpace("viewer");
      try {
        hitTestSource = await session.requestHitTestSource({ space: viewerSpace });
      } catch (error) {
        console.warn("Immersive AR started without surface hit-testing:", error);
      }
      if (isShowcaseMode) {
        showcaseGroup = await createShowcaseGroup();
        controlsHint.textContent = trackedImage && !markerTrackingUnavailable
          ? "Point at the host QR briefly to align the scene. It does not need to stay visible."
          : "QR tracking is unavailable. The combined scene will appear approximately in front of you.";
      }
    } catch (error) {
      if (session) await session.end().catch((endError) => {
        console.error("Could not end the failed immersive AR session:", endError);
      });
      cleanup();
      console.error("Could not start the AR model viewer:", error);
      throw immersiveSessionError(error);
    }
  }
  if (isShowcaseMode && !usingWebXR) {
    try {
      showcaseGroup = await createShowcaseGroup();
      showcaseGroup.position.set(0, -1.3, -1.5);
      scene.add(showcaseGroup);
      controlsHint.textContent = "Camera preview of the combined scene. Exit to return to results.";
    } catch (error) {
      cleanup();
      throw error;
    }
  }
  if (!isShowcaseMode) {
    controlsHint.textContent = usingWebXR && markerWarning
      ? `QR tracking could not be prepared. AR placement still works; saved alignment will be approximate. ${markerWarning}`
      : usingWebXR && trackedImage && markerTrackingUnavailable
        ? "QR tracking is unavailable on this device. Place models on surfaces as usual; saved alignment will be approximate."
        : usingWebXR && trackedImage
          ? "Point at the host QR briefly for shared alignment. Then place models on surfaces as usual; the QR can leave view."
          : usingWebXR && !trackedImage && hitTestSource
      ? "No shared QR marker is available. Aim at surfaces and tap Place; the final view will be approximate."
      : usingWebXR && !hitTestSource
      ? `Your model: ${catalog[modelIndex].name}. Surface detection is unavailable; tap to place it in front of you.`
      : `Your model: ${catalog[modelIndex].name}. Aim at a surface and tap to place.`;
  }

  isActive = true;
  renderer.setAnimationLoop((time, frame) => {
    if (selectionBox && selectedObject) selectionBox.update();
    if (usingWebXR && frame) {
      const referenceSpace = renderer.xr.getReferenceSpace();
      const viewerPose = referenceSpace && frame.getViewerPose(referenceSpace);
      if (isShowcaseMode && showcaseTrackingStartedAt === null) showcaseTrackingStartedAt = time;
      if (trackedImage && !markerTrackingUnavailable && referenceSpace && typeof frame.getImageTrackingResults === "function") {
        let imageTrackingResults = [];
        try {
          imageTrackingResults = frame.getImageTrackingResults();
        } catch (error) {
          if (!["InvalidStateError", "NotSupportedError"].includes(error?.name)) throw error;
          markerTrackingUnavailable = true;
          controlsHint.textContent = isShowcaseMode
            ? "QR tracking is unavailable. Showing an approximate combined view."
            : "QR tracking is unavailable on this device. Surface placement still works; saved alignment will be approximate.";
        }
        for (const result of imageTrackingResults) {
          if (result.index !== 0 || result.trackingState !== "tracked") continue;
          const markerPose = frame.getPose(result.imageSpace, referenceSpace);
          if (!markerPose) continue;
          const markerTransform = new THREE.Matrix4().fromArray(markerPose.transform.matrix);
          markerTransform.decompose(roomMarkerRoot.position, roomMarkerRoot.quaternion, roomMarkerScale);
          roomMarkerRoot.updateMatrixWorld(true);
          if (!hasTrackedRoomMarker) {
            hasTrackedRoomMarker = true;
            controlsHint.textContent = isShowcaseMode
              ? "Shared QR origin found. The marker can leave view while the scene stays aligned."
              : "Shared QR origin found. Place freely; the marker can leave view.";
            if (!isShowcaseMode && placedObjects.size) scheduleObjectSave();
          }
          if (isShowcaseMode && showcaseCanUseMarker && showcaseGroup && showcaseGroup.parent !== roomMarkerRoot) {
            if (showcaseGroup.parent) showcaseGroup.parent.remove(showcaseGroup);
            showcaseGroup.matrixAutoUpdate = true;
            showcaseGroup.position.set(0, 0, 0);
            showcaseGroup.quaternion.identity();
            showcaseGroup.scale.set(1, 1, 1);
            if (!showcaseGroup.parent) roomMarkerRoot.add(showcaseGroup);
          }
          break;
        }
      }
      if (
        trackedImage
        && !markerTrackingUnavailable
        && typeof frame.getImageTrackingResults !== "function"
      ) {
        markerTrackingUnavailable = true;
        controlsHint.textContent = isShowcaseMode
          ? "QR tracking is unavailable. Showing an approximate combined view."
          : "QR tracking is unavailable on this device. Surface placement still works; saved alignment will be approximate.";
      }
      if (viewerPose) {
        xrViewerTransform.fromArray(viewerPose.transform.matrix);
        xrViewerTransform.decompose(
          placementViewPosition,
          placementViewQuaternion,
          placementViewScale,
        );
        hasXRViewerPose = true;
        const markerSearchTimedOut = trackedImage
          && showcaseTrackingStartedAt !== null
          && time - showcaseTrackingStartedAt >= 4000;
        const shouldWaitForMarker = Boolean(
          trackedImage && showcaseCanUseMarker && !markerTrackingUnavailable
          && !hasTrackedRoomMarker && !markerSearchTimedOut,
        );
        if (
          isShowcaseMode
          && showcaseGroup
          && !showcaseGroup.parent
          && !shouldWaitForMarker
        ) {
          xrViewerTransform.decompose(showcasePosition, showcaseRotation, showcaseScale);
          showcaseForward.set(0, 0, -1).applyQuaternion(showcaseRotation);
          showcaseForward.y = 0;
          if (showcaseForward.lengthSq() < 0.001) showcaseForward.set(0, 0, -1);
          showcaseForward.normalize();
          showcaseRotation.setFromUnitVectors(showcaseForwardAxis, showcaseForward);
          if (hasShowcaseGroundPosition) {
            showcasePosition.copy(showcaseGroundPosition);
          } else {
            showcasePosition.addScaledVector(showcaseForward, 1.5);
            showcasePosition.y -= 1.5;
          }
          const showcaseBounds = new THREE.Box3().setFromObject(showcaseGroup);
          if (!showcaseBounds.isEmpty()) {
            const center = showcaseBounds.getCenter(new THREE.Vector3());
            showcasePosition.add(
              new THREE.Vector3(-center.x, -showcaseBounds.min.y, -center.z)
                .applyQuaternion(showcaseRotation),
            );
          }
          showcaseScale.set(1, 1, 1);
          showcaseGroup.position.copy(showcasePosition);
          showcaseGroup.quaternion.copy(showcaseRotation);
          showcaseGroup.scale.copy(showcaseScale);
          scene.add(showcaseGroup);
          controlsHint.textContent = trackedImage && showcaseCanUseMarker && !markerTrackingUnavailable
            ? "QR not found yet. Showing an approximate view; point at the QR to align it."
            : "Showing an approximate combined view without a shared QR alignment.";
        }
      }
      if (hitTestSource && referenceSpace) {
        const results = frame.getHitTestResults(hitTestSource);
        if (isShowcaseMode) {
          hasShowcaseGroundPosition = false;
          for (const result of results) {
            const pose = result.getPose(referenceSpace);
            if (!pose) continue;
            const poseMatrix = new THREE.Matrix4().fromArray(pose.transform.matrix);
            showcaseRotation.setFromRotationMatrix(poseMatrix);
            showcaseUp.set(0, 1, 0).applyQuaternion(showcaseRotation);
            if (showcaseUp.y < 0.8) continue;
            showcaseGroundPosition.setFromMatrixPosition(poseMatrix);
            hasShowcaseGroundPosition = true;
            break;
          }
        } else if (results.length) {
          const pose = results[0].getPose(referenceSpace);
          if (pose) {
            reticle.visible = true;
            reticle.matrix.fromArray(pose.transform.matrix);
          }
        } else {
          reticle.visible = false;
        }
      }
      if (!isShowcaseMode && placedObjects.size) {
        const targetHit = getPlacementTarget();
        if (targetHit) {
          targetBounds.setFromObject(targetHit.object);
          reticle.matrix.decompose(
            placementReticlePosition,
            placementReticleQuaternion,
            placementReticleScale,
          );
          placementReticleQuaternion.identity();
          placementReticlePosition.copy(targetHit.point);
          placementReticlePosition.y = targetHit.point.y + 0.01;
          reticle.matrix.compose(
            placementReticlePosition,
            placementReticleQuaternion,
            placementReticleScale,
          );
          reticle.visible = true;
          reticle.material.color.setHex(0x42d89a);
        } else {
          reticle.material.color.setHex(0xffffff);
        }
      }
      updateDrag();
    }
    renderer.render(scene, camera);
  });

  return session;
}

function immersiveSessionError(error) {
  if (error?.name === "NotSupportedError") {
    return new Error("This device or browser cannot start immersive AR with the required controls. Use a compatible AR browser, such as Chrome on Android.");
  }
  if (error?.name === "NotAllowedError" || error?.name === "SecurityError") {
    return new Error("The XR viewer denied camera passthrough. Allow camera/motion access for this site and start AR from its immersive browser, not a regular web tab.");
  }
  const details = error?.message ? ` ${error.message}` : "";
  const browserHint = /Android/i.test(navigator.userAgent)
    ? " On Android, immersive WebXR generally requires Chrome; use the camera-preview option if this browser does not support it."
    : "";
  return new Error(`Could not start immersive AR.${details} Check this viewer's WebXR and camera permissions, then try again.${browserHint}`);
}

function throwCameraError(error) {
  console.error("Could not start the camera preview:", error);
  if (error.name === "NotAllowedError") {
    throw new Error("Allow camera access in your browser settings, then try again.");
  }
  throw new Error("Could not open the camera. Check camera permissions and try again.");
}

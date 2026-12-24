"use strict";

const MAX_SIDE = 1280;
const picture = $("picture");
// Only the newest selection may update the page.
let selection = 0;
let lastData = null;
let people = [];
let selectedId = null;
const source = document.createElement("canvas"); // the picture without markings

// Redraws the picture with everyone marked, and shows the selected person.
function present() {
    const context = picture.getContext("2d");
    context.drawImage(source, 0, 0);
    const main = Analysis.selected(people, selectedId);
    drawPeople(context, people, main?.id ?? null);
    showResults(main ?? { face: null, pose: null });
    renderPeople(people, main?.id ?? null, (id) => {
        selectedId = id;
        present();
    });
}

async function analyzeFile(file) {
    const current = ++selection;
    lastData = null;
    people = [];
    selectedId = null;
    $("report").hidden = true;
    $("stage").hidden = true;
    setStatus("در حال خواندن عکس...");

    let bitmap;
    try {
        bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    } catch (error) {
        console.error(error);
        if (current === selection) setStatus("این فایل تصویرِ قابل خواندن نیست.");
        return;
    }
    if (current !== selection) return;

    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    picture.width = Math.max(1, Math.round(bitmap.width * scale));
    picture.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = picture.getContext("2d");
    source.width = picture.width;
    source.height = picture.height;
    context.fillStyle = "#fff"; // transparent PNGs would turn black in JPEG
    context.fillRect(0, 0, picture.width, picture.height);
    context.drawImage(bitmap, 0, 0, picture.width, picture.height);
    bitmap.close();
    source.getContext("2d").drawImage(picture, 0, 0);
    $("stage").hidden = false;
    $("stage").classList.add("busy");
    setStatus("در حال تحلیل...");

    try {
        const blob = await new Promise((resolve) => picture.toBlob(resolve, "image/jpeg", 0.9));
        const data = await analyze(blob);
        if (current !== selection) return;
        lastData = data;
        people = Analysis.createTracker()(data.people, 0);
        $("report").hidden = false;
        renderQuality(data.quality?.issues ?? []);
        present();
        setStatus(!people.length ? "فردی در عکس شناسایی نشد."
            : people.length > 1 ? `تحلیل ${number(people.length)} نفر انجام شد.` : "تحلیل انجام شد.");
    } catch (error) {
        console.error(error);
        if (current === selection) setStatus(error.message);
    } finally {
        if (current === selection) $("stage").classList.remove("busy");
    }
}

$("file").addEventListener("change", (event) => {
    const [file] = event.target.files;
    event.target.value = ""; // allow choosing the same file again
    if (file) analyzeFile(file);
});
picture.addEventListener("click", (event) => {
    const [x, y] = clickPosition(event, picture, false);
    const hit = Analysis.personAt(people, x, y);
    if (hit) {
        selectedId = hit.id;
        present();
    }
});
$("sample").addEventListener("click", async () => {
    try {
        const response = await fetch($("sample").dataset.src);
        analyzeFile(await response.blob());
    } catch (error) {
        console.error(error);
        setStatus("عکس نمونه دریافت نشد.");
    }
});

const drop = $("drop");
for (const type of ["dragenter", "dragover"]) {
    document.addEventListener(type, (event) => {
        event.preventDefault();
        drop.classList.add("over");
    });
}
document.addEventListener("dragleave", (event) => {
    if (!event.relatedTarget) drop.classList.remove("over");
});
document.addEventListener("drop", (event) => {
    event.preventDefault();
    drop.classList.remove("over");
    const [file] = event.dataTransfer.files;
    if (file) analyzeFile(file);
});
document.addEventListener("paste", (event) => {
    const file = [...event.clipboardData.files].find((f) => f.type.startsWith("image/"));
    if (file) analyzeFile(file);
});

$("savePicture").addEventListener("click", () => {
    picture.toBlob((blob) => blob && download("analysis.png", blob), "image/png");
});
$("saveJson").addEventListener("click", () => {
    const text = JSON.stringify(lastData, null, 2);
    download("analysis.json", new Blob([text], { type: "application/json" }));
});

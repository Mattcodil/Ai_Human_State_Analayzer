"use strict";

const MAX_SIDE = 1280;
const picture = $("picture");
// Only the newest selection may update the page.
let selection = 0;

async function analyzeFile(file) {
    const current = ++selection;
    $("results").hidden = true;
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
    context.fillStyle = "#fff"; // transparent PNGs would turn black in JPEG
    context.fillRect(0, 0, picture.width, picture.height);
    context.drawImage(bitmap, 0, 0, picture.width, picture.height);
    bitmap.close();
    $("stage").hidden = false;
    setStatus("در حال تحلیل...");

    try {
        const blob = await new Promise((resolve) => picture.toBlob(resolve, "image/jpeg", 0.9));
        const data = await analyze(blob);
        if (current !== selection) return;
        drawShapes(context, data);
        showResults(data);
        setStatus(data.face || data.pose ? "تحلیل انجام شد." : "فردی در عکس شناسایی نشد.");
    } catch (error) {
        console.error(error);
        if (current === selection) setStatus(error.message);
    }
}

$("file").addEventListener("change", (event) => {
    const [file] = event.target.files;
    event.target.value = ""; // allow choosing the same file again
    if (file) analyzeFile(file);
});

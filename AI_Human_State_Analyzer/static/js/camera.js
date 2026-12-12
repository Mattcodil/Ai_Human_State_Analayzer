const video = document.getElementById("camera");
const button = document.getElementById("startCamera");

button.addEventListener("click", async () => {
    try {
        const stream = await navigator.mediaDevices.getUserMedia({
            video: true,
            audio: false
        });

        video.srcObject = stream;
    } catch (error) {
        console.error("Camera access failed:", error);
        alert("Could not access camera.");
    }
});

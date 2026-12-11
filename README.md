# My Memory Box

My Memory Box is a digital archive of my physical collection of letters and photos. I used two local models, running on my own laptop so the letters never left it, to transcribe the letters and then interpret them.

First, **Qwen3-VL-8B** read photos of my handwritten letters and transcribed them, and I corrected its readings. I then wrote code to build an interface that serves as a database of the letters and photos I scanned, and that counts the words people used to describe me. Finally, I used **Qwen3.5-9B** to read the letters and describe who I am through them, and to give advice on situations I'm facing, with every phrase traced back to the actual letters in my database.

I made this project for myself, as a new way of experiencing my beloved memory box. My photos and letters don't often get looked through, and I wondered what knowledge or evidence of me could be extracted from them.

## Try it

The online version uses **sample letters and pictures**, not my real ones, which stay private on my laptop. It also runs without the models, so:

- "Who am I?" shows clouds built from the describing words counted in the letters.
- "What would I do?" answers with the advice from the letters that best matches what you type.

## How it works

- `memorybox.py`: one Python script (standard library only) that runs the whole pipeline:
  - `read`: sends each letter photo to Qwen3-VL through llama.cpp and saves the transcription to a SQLite database.
  - `export` / `import`: round-trip the transcriptions through a spreadsheet for corrections.
  - `site`: builds the website.
  - `demo`: makes the online copy in `docs/`.
- `docs/`: the website (HTML, CSS and JavaScript, no frameworks), served by GitHub Pages.
- Both models run locally with [llama.cpp](https://github.com/ggml-org/llama.cpp).

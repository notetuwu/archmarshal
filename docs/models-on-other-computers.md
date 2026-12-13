# Models on your other computers

A model can run on another computer of yours, such as a Raspberry Pi or a PC with a graphics card, and still be picked in Archmarshal like one on this computer. Add the computer under **Settings → Local models → Other computers**. Archmarshal uses it as soon as it answers. It never starts, installs or downloads anything there.

## On the other computer

Make the model server listen on the network, not only on itself:

- **Ollama**: set `OLLAMA_HOST=0.0.0.0` and restart Ollama. On Linux: `sudo systemctl edit ollama`, add `Environment="OLLAMA_HOST=0.0.0.0"` under `[Service]`, then `sudo systemctl restart ollama`. Its port is 11434.
- **llama.cpp**: `llama-server -m model.gguf --host 0.0.0.0 --port 8080`. Add `--jinja` so the model can call tools.
- **LM Studio**: in the Developer tab, turn on **Serve on Local Network**. Its port is 1234.
- **vLLM, a gateway, anything else that speaks the OpenAI API**: listen on `0.0.0.0` and note the port.

Then allow that port in the other computer's firewall (`sudo ufw allow 11434/tcp` on a Pi with ufw).

## In Archmarshal

1. Settings → Local models → **Other computers** → **Add a computer**.
2. Give it a name and type its address the way you know it: `raspberrypi.local`, `192.168.1.50:11434`, `http://pi:8080/v1`. Without `http://` or `/v1` is fine.
3. **Test** says what answered (Ollama or OpenAI-compatible), how fast, and how many models it has. **Speaks** is set from that. You can change it.
4. Save. Its models show in every model menu under its name, as **Your network**.

An address on your own network (`192.168…`, `10…`, `172.16–31…`, `.local`, `.lan`, a Tailscale `100.64…` or `*.ts.net` address) counts as yours. For a public address that is your own machine, tick **This is my own computer**. Untick it to treat a network address as an online service.

An API key is optional. It stays on this computer. Archmarshal warns when a key would go over plain `http` to an address outside your network.

## What a model there may do

It is treated like a model on this computer, except that Archmarshal never starts it:

- Mail may go to it without **Let online models read mail**. The email goes to that computer.
- Code mode works with **Ollama** there (it speaks the API code mode needs), with the same rules as a model here. A server that speaks only the OpenAI API can chat, but can't work in a folder.
- Helpers in code mode work one at a time, as set in Settings → Chat.
- It doesn't count against any plan, and has no usage limits.

If **Ollama's own address** (Local models → Ollama) points at another computer, Archmarshal treats it the same way: no Start or Install buttons, and downloads there happen on that computer.

## Slow computers

The model list waits about two seconds for each computer. One that is slower, or off, doesn't hold up the others: its models from last time are shown, marked "from before", or it says it isn't answering. The first answer can take long while the model loads there. The chat then says "Loading the model on <name>". Stop cancels it.

## What fits a Raspberry Pi 5

Small models only. Measured figures vary a lot with cooling, memory and quantization; roughly, at 4-bit:

- **1B** (Gemma 3 1B, Llama 3.2 1B, Qwen3 1.7B): about 8 to 20 tokens a second. Good for conversation mode and suggestions.
- **3–4B** (Llama 3.2 3B, Qwen3 4B): about 4 to 6 tokens a second. Usable, slow.
- **7–8B**: about 2 tokens a second, on an 8 GB or 16 GB Pi. Too slow to talk with.

Tool calling and code mode want bigger models: keep those on a computer with a graphics card. Sources: [Jeff Geerling's ai-benchmarks](https://github.com/geerlingguy/ai-benchmarks), [an evaluation of LLMs on single-board computers](https://arxiv.org/abs/2511.07425v1), [llama.cpp vs Ollama on a Pi](https://dev.to/baretensor/llamacpp-vs-ollama-on-raspberry-pi-the-performance-trade-off-nobody-talks-about-4hg0).

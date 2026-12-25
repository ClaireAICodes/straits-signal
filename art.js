// Jasmine’s engraving, adapted from design/studies.js without the study UI.
const repeat = (n, draw) => Array.from({length:n}, (_,i) => draw(i)).join('');
export function engrave(sea) {
  sea.innerHTML = `<defs><linearGradient id="light"><stop stop-color="#ffdd91" stop-opacity="0"/><stop offset="1" stop-color="#ffe9af" stop-opacity=".95"/></linearGradient></defs>
  <g id="beam"><path fill="url(#light)" d="M55 2L324 47V51L55 74Z"/><circle class="halo" cx="324" cy="49" r="11" fill="#ffce77" opacity=".23"/></g>
  <circle cx="103" cy="92" r="35" fill="#ff8555"/>
  <path stroke="#082e32" fill="none" stroke-width="2" d="M89 73q5 0 7 4 2-4 7-4m4-7q4 0 6 3 2-3 6-3"/>
  <path fill="#397973" d="M212 95l42-11 23 1 16-5 24 2 38-8 23 4 42-17v65H212"/>
  <path fill="#06262b" d="M242 112l45-21 25-1 14-9 40 8 35-6 19-7v58z"/>
  <g fill="#f4f5e9"><path d="M314 93l5-37h10l5 37zM318 45h12v9h-12z"/><path d="M313 55h22M324 42v-9" stroke="#f4f5e9" stroke-width="2"/></g>
  <path fill="#ff8555" d="M315 45l9-8 9 8zM318 63h12l1 8h-14zM316 79h16l1 8h-18z"/><path stroke="#082e32" d="M320 45v9m8-9v9m-4 33v6" stroke-width="2"/>
  <g class="water">${repeat(3,k=>{
    const d=['M-5 87 Q65 80 128 96 T264 97 T430 100','M-5 104 C87 68 158 141 242 107 S342 128 430 91','M-5 125 C80 90 122 155 225 125 S346 147 430 110'][k];
    return `<path fill="#082e32" d="${d}V170H-5Z"/><g fill="none" stroke="${['#75b7a8','#4da79e','#63bfb1'][k]}">${repeat(k===2?16:10,i=>`<path opacity="${1-i*.052}" transform="translate(0 ${i*3.8})" d="${d}"/>`)}</g>`;
  })}</g>`;
}

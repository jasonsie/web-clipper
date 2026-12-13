# Widget fixture

Prose before the widget.

<div id="fixture-widget" style="font-family: sans-serif; padding: 16px; background: #f8f9fa;">
  <h3 style="margin: 0 0 8px 0;">Fixture Widget</h3>
  <p class="pill">styled by a rule</p>
  <div id="fw-slider"></div>

  <div id="fw-ticks"></div>
  <div id="fw-random"></div>
  <div id="fw-year"></div>
  <canvas id="fw-canvas" width="40" height="20" style="width: 40px; height: 20px;"></canvas>
  <button id="fw-button" onclick="window.fwClicked = true">Run</button>
  <pre id="fw-pre"></pre>
</div>

<style>
.pill { background-color: rgb(52, 168, 83); color: white; width: 50%; }
.pill:hover { background-color: red; }
</style>

<script>
(function () {
  document.getElementById("fw-slider").innerHTML =
    '<input type="range" id="fw-range" min="0" max="200" value="50" style="width:100%;accent-color:#4285f4;">' +
    '<input type="range" id="fw-range-pale" min="0" max="10" value="5" style="width:100%;accent-color:#fbbc04;">';
  var ticks = 0;
  setInterval(function () {
    ticks += 1;
    document.getElementById("fw-ticks").textContent = "ticks: " + ticks;
  }, 100);
  document.getElementById("fw-random").textContent = "random: " + Math.random();
  document.getElementById("fw-year").textContent = "year: " + new Date().getUTCFullYear();
  var ctx = document.getElementById("fw-canvas").getContext("2d");
  ctx.fillStyle = "#ea4335";
  ctx.fillRect(0, 0, 40, 20);
  document.getElementById("fw-pre").textContent = "first\n\nthird [[not a link]]";
})();
</script>

Prose after the widget.

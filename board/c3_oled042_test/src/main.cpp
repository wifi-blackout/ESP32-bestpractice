// Perimeter test for the 0.42 inch 72 x 40 OLED on small ESP32-C3 boards (I2C 0x3C, SDA GPIO5, SCL GPIO6).
//
// Scrolls the constructor's name across the glass, then draws a one-pixel box on the outermost rows
// and columns, then the same picture inverted, and repeats. It uses U8g2's 72X40_ER constructor, which
// places the picture at column 28 of the controller's memory and scans 40 rows. If all four lines
// show and touch the edge of the glass, that constructor fits the panel.
// A solid block marks the top-left corner; a short tick marks the bottom-right.

#include <Arduino.h>
#include <U8g2lib.h>
#include <Wire.h>

static const int PIN_SDA = 5, PIN_SCL = 6;
static const int W = 72, H = 40;

static U8G2_SSD1306_72X40_ER_F_HW_I2C oled(U8G2_R0, U8X8_PIN_NONE, PIN_SCL, PIN_SDA);

static bool present = false;

static void drawBox(bool inverted) {
  oled.clearBuffer();
  if (inverted) { // every pixel lit except the box: a missing edge row shows as a lit line
    oled.drawBox(0, 0, W, H);
    oled.setDrawColor(0);
  }
  oled.drawFrame(0, 0, W, H);          // rows 0 and 39, columns 0 and 71
  oled.drawBox(2, 2, 3, 3);            // top-left
  oled.drawHLine(W - 8, H - 3, 5);     // bottom-right
  oled.setFont(u8g2_font_6x10_tr);
  oled.drawStr(18, 18, "72x40");
  oled.drawStr(12, 30, inverted ? "inverted" : "perimeter");
  oled.setDrawColor(1);
  oled.sendBuffer();
}

void setup() {
  Serial.begin(115200);
  oled.setBusClock(400000);
  oled.begin(); // starts Wire on the two pins
  Wire.beginTransmission(0x3C);
  present = Wire.endTransmission() == 0; // checked once, at start
}

// One pass of the constructor's name across the glass, right to left.
static const char NAME[] = "U8G2_SSD1306_72X40_ER";
static void scrollName() {
  oled.setFont(u8g2_font_9x15_tr);
  int width = oled.getStrWidth(NAME);
  for (int x = W; x > -width; x -= 2) {
    oled.clearBuffer();
    oled.drawStr(x, 25, NAME);
    oled.sendBuffer();
    delay(15);
  }
}

void loop() {
  // the name scrolls past once, then the perimeter box for 6 s, then the same inverted for 2 s
  // (the inverted picture makes a cut-off edge easier to see), then round again
  scrollName();
  drawBox(false);
  // repeated each cycle, so a host that attaches late still sees it
  Serial.printf("C3OLED/1 %s display addr=0x3C sda=%d scl=%d constructor=U8G2_SSD1306_72X40_ER box=%dx%d\n",
                present ? "PASS" : "FAIL", PIN_SDA, PIN_SCL, W, H);
  delay(6000);
  drawBox(true);
  delay(2000);
}

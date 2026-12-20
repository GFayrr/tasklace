# Themes

A theme changes the colors of Tasklace: nothing else, neither its font nor its layout. It belongs to your computer. It is
never written in a plan, so everyone in a shared plan keeps their own, and a PDF always keeps its white page.

Choose a theme in **Tasklace settings**, under **Appearance**:

- **Sand & Graphite**, the light theme Tasklace starts with;
- **Graphite**, the dark one;
- **Same as the system**, one or the other as your computer is set;
- any custom theme you added.

The colors of tags never change with the theme, since they are part of the plan. On a dark theme, a bar too dark to stand
out gets a thin light edge.

## Add, change or remove a custom theme

- **Add a theme…** checks a `.tasklace-theme` file, copies it into the themes folder and shows it at once. When some of its
  colors are too close to read easily, Tasklace names them and asks whether to keep the theme.
- **Open the themes folder** shows the files themselves. You can put a theme there or change one: Tasklace reads the
  folder again each time Tasklace settings open, and when it starts.
- **Remove** moves the file of a theme to the trash.

When the file of the theme you chose is gone or can no longer be used, Tasklace shows Sand & Graphite again and tells you.

## Write a theme

A theme is a JSON text file whose name ends with `.tasklace-theme`. This one is Graphite under another name; copy it and
change its colors:

```json
{
  "format": "tasklace-theme",
  "version": 1,
  "name": "My theme",
  "colors": {
    "background": "#1B1A18",
    "surface": "#24231F",
    "panel": "#2C2A26",
    "border": "#45423C",
    "text": "#ECEAE5",
    "textSecondary": "#ABA69D",
    "action": "#E9E6E0",
    "actionHover": "#CFCAC1",
    "actionText": "#1B1A18",
    "selection": "#36342F",
    "focus": "#7FA6E3",
    "success": "#6BC08F",
    "warning": "#E2B25E",
    "error": "#F28B82",
    "bar": "#8F897F",
    "nonWorking": "#22211E",
    "gridLine": "#2B2926"
  }
}
```

The name has 1 to 50 characters. The 17 colors are all required, each written as `#` and six hexadecimal digits:

| Color           | Where it shows                                  |
| --------------- | ----------------------------------------------- |
| `background`    | Behind everything                               |
| `surface`       | Windows, the table and the timeline             |
| `panel`         | Bars of tools and headings                      |
| `border`        | Lines around fields, buttons and windows        |
| `text`          | Text                                            |
| `textSecondary` | Hints and less important text                   |
| `action`        | Main buttons, and the line under critical tasks |
| `actionHover`   | Main buttons under the pointer                  |
| `actionText`    | Text on main buttons                            |
| `selection`     | The selected task                               |
| `focus`         | The outline of the field in use, and links      |
| `success`       | Messages that all went well                     |
| `warning`       | Warnings                                        |
| `error`         | Errors and conflicts                            |
| `bar`           | Tasks without a tag                             |
| `nonWorking`    | Days without work on the timeline               |
| `gridLine`      | Lines of the timeline                           |

Tasklace treats a theme with a dark `background` as a dark theme: the frame of the window and the fields the system draws
turn dark too.

### Contrast

Tasklace measures the contrast of 19 pairs of colors, following level AA of the
[WCAG](https://www.w3.org/TR/WCAG22/#contrast-minimum): 4.5:1 for text, 3:1 for bars, buttons and outlines. The two
official themes pass every one of them. A custom theme that does not can still be used, after a warning.

### What Tasklace refuses

A theme file is read like any file from outside, and never runs anything. Tasklace refuses a file that is larger than
64 kB, is not such a JSON text, lacks a color, writes one in another way, holds any other key, or comes from a newer
version of Tasklace. It says what to change. It reads at most 64 themes.

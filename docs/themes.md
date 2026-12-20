# Themes

A theme changes the colors of Tasklace: nothing else, neither its font nor its layout. It belongs to your computer. It is
never written in a plan, so everyone in a shared plan keeps their own, and a PDF always keeps its white page.

Choose a theme in **Tasklace settings**, under **Appearance**. Tasklace settings open from the Tasklace menu at the end of
the toolbar, or from the foot of the welcome screen. You can choose:

- **Sand & Graphite**, the light theme Tasklace starts with;
- **Graphite**, the dark one;
- **Same as the system**, one or the other as your computer is set;
- any custom theme you added.

The colors of tags never change with the theme, since they are part of the plan. On a dark theme, a bar too dark to stand
out gets a thin light edge.

## Add, change or remove a custom theme

- **Add a theme…** checks a `.tasklace-theme` file, copies it into the themes folder and shows it at once. When some of its
  colors are too close to read easily, Tasklace names them and asks whether to keep the theme. Going back shows the
  previous theme again and leaves the new one in the list; **Remove** takes it away.
- **Open the themes folder** shows the files themselves. You can put a theme there or change one: Tasklace reads the
  folder again each time Tasklace settings open, and when it starts. Choosing a theme that is hard to read asks the same
  question.
- **Remove** moves the file of a theme to the trash.

When the file of the theme you chose is gone, Tasklace shows Sand & Graphite again and tells you. When the file is still
there but cannot be used for now, because a change left a mistake in it for example, Tasklace shows Sand & Graphite
meanwhile: your choice is kept, and your theme comes back once its file is right again.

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

| Color           | Name in the warnings      | Where it shows                                                                            |
| --------------- | ------------------------- | ----------------------------------------------------------------------------------------- |
| `background`    | background                | Behind everything, and the headings of the table and the timeline                         |
| `surface`       | windows and tables        | Windows, the table and the timeline                                                       |
| `panel`         | panels                    | Buttons and rows under the pointer, and the ground of small areas such as the zoom choice |
| `border`        | borders                   | Lines around fields, buttons and windows                                                  |
| `text`          | text                      | Text, summary bars, and milestones without a tag                                          |
| `textSecondary` | secondary text            | Hints and less important text                                                             |
| `action`        | buttons                   | Main buttons, critical tasks, deadlines that are met, and the handles that link tasks     |
| `actionHover`   | buttons under the pointer | Main buttons under the pointer                                                            |
| `actionText`    | button text               | Text on main buttons and on the red buttons that delete                                   |
| `selection`     | selection                 | The selected task, and rows and menu items under the pointer                              |
| `focus`         | links and focus outline   | The outline of the field in use, and links                                                |
| `success`       | sharing dot               | The dot that says a shared plan is connected                                              |
| `warning`       | warnings                  | Warnings, and tasks late on their baseline                                                |
| `error`         | errors                    | Errors, conflicts and the line of today                                                   |
| `bar`           | bars without a tag        | Tasks without a tag                                                                       |
| `nonWorking`    | non-working days          | Days without work on the timeline                                                         |
| `gridLine`      | grid lines                | Lines of the table and the timeline                                                       |

Tasklace treats a theme with a dark `background` as a dark theme: the frame of the window and the fields the system draws
turn dark too.

### Contrast

Tasklace measures the contrast of 23 pairs of colors, following level AA of the WCAG: 4.5:1 for
[text](https://www.w3.org/TR/WCAG22/#contrast-minimum) and links, 3:1 for
[bars, buttons and the rest](https://www.w3.org/TR/WCAG22/#non-text-contrast). The two
official themes pass every one of them. A custom theme that does not can still be used, after a warning.

### What Tasklace refuses

A theme file is read like any file from outside, and never runs anything. Tasklace says what to change in a file it
refuses, which is one that:

- is larger than 64 KiB, or cannot be read;
- has a name with “:”, “\\” or hidden characters;
- is not a JSON text saved as UTF-8, or not a Tasklace theme of version 1;
- comes from a newer version of Tasklace;
- lacks its name or a color, or writes one in another way;
- holds any other key.

It reads at most 64 themes.

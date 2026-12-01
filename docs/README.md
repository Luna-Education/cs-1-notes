# CS 1 C Programming Notes

Notes for an introductory computer science course, with code you can run right in the page.

## Try it

Every code block with a **Run** button is live. Click **Run** to execute it, or click into the code to change it first.

```c
#include <stdio.h>

int main(void) {
    printf("Hello, CS 1!\n");
    return 0;
}
```
<codapi-snippet sandbox="gcc" editor="full"></codapi-snippet>

```cpp
#include <iostream>

int main() {
    std::cout << "Hello from C++!" << std::endl;
    return 0;
}
```
<codapi-snippet sandbox="cpp" editor="full"></codapi-snippet>

## Topics

### Fundamentals of C

- [Basics](foundation/basics.md)
- [Console I/O](input-output/console-io.md)
- [Boolean Expressions](boolean-expressions/bool.md)
- [If Statements](conditionals/if-statements.md)
- [Simple Functions and Global Variables](functions/simple_functions_and_global_vars.md)
- [Function Parameters](functions/functions_with_parameters.md)
- [Loops](loops/loops.md)
  - [While Loops](loops/while-loops.md)
  - [For Loops](loops/for-loops.md)
  - [Do While Loops](loops/do-while.md)
- [Pointers](memory/pointers.md)
- [Struct](struct/struct.md)
- [Arrays](memory/arrays.md)

## Using the code editor

| Action          | Shortcut                                                          |
|-----------------|-------------------------------------------------------------------|
| Run the code    | Click **Run**, or <kbd>Ctrl</kbd>/<kbd>⌘</kbd> + <kbd>Enter</kbd> |
| Undo            | <kbd>Ctrl</kbd>/<kbd>⌘</kbd> + <kbd>Z</kbd>                       |
| Redo            | <kbd>Ctrl</kbd>/<kbd>⌘</kbd> + <kbd>Shift</kbd> + <kbd>Z</kbd>    |
| Indent          | <kbd>Tab</kbd>                                                    |
| Hide the output | <kbd>Esc</kbd>                                                    |

To start over, reload the page. Use the ☀️/🌙 button in the top-right corner to switch between light and dark mode.

Code runs in a sandbox with no internet access, and each run has a few seconds to finish.

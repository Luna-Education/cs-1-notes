# `struct` - Structuring Data

When we deal with data, we often want to "group" certain values together.

For example, consider what information is typically associated with a file:

- Name
- Path (e.g., C:\\Program Files (x86)\\Steam\\steam.exe)
- File Size
- Last Accessed Time
- Last Modified Time
- Created At Time
- File Permissions


It would be difficult to store this information for a collection of files. Suppose you wanted to compare two files, we'd need to store the data like this:

```c
const char* first_file_name = "fileA.txt";
const char* first_file_path = "~/fileA.txt";
size_t first_file_size = 1024;
time_t first_LAT = 90182347512; // these times are nonsensical
time_t first_LMT = 92371289037;
time_t first_CAT = 19029812414;
int first_file_permissions = 0667; // octals!

const char* second_file_name = "fileB.txt";
const char* second_file_path = "~/fileB.txt";
size_t second_file_size = 2028;
time_t second_LAT = 1289073;
time_t second_LMT = 1289073;
time_t second_CAT = 1289073;
int second_file_permissions = 0667; // octals!
```

This "works", but it isn't great. If we wanted to write a function that did the comparison, it would have the following definition:

```c
bool compare_file_data(
    const char* first_file_name,
    const char* first_file_path,
    size_t first_file_size,
    time_t first_LAT,
    time_t first_LMT,
    time_t first_CAT,
    int first_file_permissions,
    const char* second_file_name,
    const char* second_file_path,
    size_t second_file_size,
    time_t second_LAT,
    time_t second_LMT,
    time_t second_CAT,
    int second_file_permissions
) {
    // implementation
}
```

At this point, we should be asking ourselves, "Do I really want to do this"? The answer is, hopefully, no. Luckily, this problem is a central point that nearly all programming languages made after 1947 address.

C's approach to this problem is the `struct`:

```c
struct <STRUCT_NAME> {
    <TYPE> <VARIABLE_NAME>;
    <TYPE> <VARIABLE_NAME>;
    // no limit to type and variable name
};
```

The `struct` is a definition of a collection of variables. It can be used wherever a type is normally given, including as arguments to a function and as a return type.

An example of using a struct to store a two-dimensional point is as follows:
```c
#include <stdio.h>

struct Point2D {
    double x, y;
};

struct Point2D scale(struct Point2D p, double scaling_factor) {
    struct Point2D scaled_p;
    scaled_p.x = p.x * scaling_factor;
    scaled_p.y= p.y * scaling_factor;

    return scaled_p;
}

void print_point(struct Point2D p) {
    printf("(x,y) = (%.2f, %.2f)", p.x, p.y);
}

int main() {
    struct Point2D p, q; // create two variables p & q
    p.x = 1;

    q = scale(p, 2); // scale p by 2 and store the result in q

    print_point(p);
    puts(""); // print a blank string so it inserts the newline character
    print_point(q);
}
```
<codapi-snippet sandbox="cpp" editor="full"></codapi-snippet>

There are some important things you have to remember when working with `struct`s:
1. `struct`s are **copied** when you pass them to a function and when you return them. It is impossible to "accidentally" modify the original value, and you instead have to do something special (see [pointers](/functions/functions_with_parameters.md) for more information)

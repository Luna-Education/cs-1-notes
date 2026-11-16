# `struct` - Structuring Data

## Motivation for the `struct`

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
    p.y = 0;

    q = scale(p, 2); // scale p by 2 and store the result in q

    print_point(p);
    puts(""); // print a blank string so it inserts the newline character
    print_point(q);
}
```
<codapi-snippet sandbox="cpp" editor="full"></codapi-snippet>

There are some important things you have to remember when creating `struct`s:
1. `struct`s are **copied** when you pass them to a function and when you return them. It is impossible to "accidentally" modify the original value, and you instead have to do something special (see [pointers](/memory/pointers.md) for more information). Be careful though: the copy is _shallow_. If a struct contains a pointer, the copy points to the **same** data as the original, so that data can still be changed through the copy.
2. `struct`s are initialized to zero when created **outside** a function, and **do not** do anything to the memory when created inside a function (using the no initializer declaration like we have here).

```c
// assume Point2D from before is already defined

struct Point2D p; // ALWAYS!!! set to zero

int main() {
    struct Point2D q; // unknown, stores whatever data was previously at this memory address
}
```

> An unknown value can be _any_ value, including zero. Some compilers (especially debug builds) may happen to zero $q$, but nothing guarantees it, so you should _never_ rely on this assumption.

## Creating `struct`s better

Often, we will know what we want to set the values to. We can use a feature called "struct initialization" to create these on the same line.

### Empty Initialization

There are times when you want to set all the values of a struct to 0 when you create it within a function. You can use the following syntax to do so:

```c
struct Point2D p = {0};
```

Here, both $x$ and $y$ will be guaranteed to be zero.

> Starting with C23, you can now do `struct Point2D p = {};`. However, very few projects use C23, and we are using C11 in this class, so this is not a feature you will have access to.

### List Initialization

If you know the values, then you can initialize the variables in order, separated by commas, in the curly braces:
```c
// Reminder: we define x and then y
struct Point2D {
    double x, y;
};

struct Point2D p = {1, 2}; // sets x to 1 and y to 2
```

We can also only give a certain subset of the values, e.g., giving $x$ a value but not $y$:

```c
struct Point2D p = {4}; // x is 4, y is zero
```

This is a feature called partial initialization.

### Named Initialization

More often than not, there are some values we want to set and not others. This leads us to the final improvement for creating structs: named initialization:

```c
struct Point2D p = {.x = 1, .y = 5};
```

Our definitions for variables should be separated by commas, and should have the following format:

```
.<VARIABLE_NAME> = <VALUE>
```

When you set some values and not others, you end up with partial initialization:

```c
struct Point2D p = {.y = 5}; // (0, 5)
```

## Naming `struct`s better

So far, we've had to type `struct Point2D` everywhere we've wanted to use the type. Luckily, many people found this annoying and C has a feature we can use: `typedef`.

There are three ways to use it, with one key difference between the first/second and third way.

### Giving a struct a _nickname_

We can first give a struct a nickname. We create a "government" name that the compiler knows and then we make a better nickname to call it in our code:
```c

// pick ONE of these ways, defining the same struct twice is an error

// First Way
typedef struct point_2d Point2D;

struct point_2d {
    double x, y;
};

// First (version 2) Way

struct point_2d {
    double x, y;
} typedef Point2D;


// either way we create it, we can still use it like so:

Point2D p; // look ma, no `struct`!

void printPoint2D(Point2D p) {
    // lazy, no impl here
}
```

While we could still use `struct point_2d` to refer to the struct, we would instead prefer to use `Point2D` instead.


There are two ways we can give a struct a nickname. 
First, is to tell the compiler that there will _eventually_ be a struct named `point_2d` in the future and give it this nickname when it does see it.

The other is to tell the compiler when the struct is "born", giving it the nickname **after** it is known to the compiler.

The important part of both of these ways is that the struct has a _tag_ (here, `chain_link`), a name the compiler knows while it is still reading the struct's definition. This means the struct **can include the memory address of another struct of the same type as an element**:

```c
#include <stdio.h>

struct chain_link {
    struct chain_link *next;
    int link_number;
} typedef ChainLink;

void print_chain(ChainLink start) {
    while (1) {
        printf("%d ", start.link_number);

        if (start.next == NULL) {
            break; // this was the last link
        }

        start = *start.next; // move on to the next link
    }

    puts("");
}

```

### Giving a struct a _name_

The third way skips the "government" name entirely. We create a struct with no tag (an _anonymous_ struct) and immediately give it a name with `typedef`:

```c
// Third Way
typedef struct {
    double x, y;
} Point2D;

Point2D p; // works exactly the same as before
```

This is the shortest way to write it, but it comes with the key difference mentioned earlier: since the struct has no tag, there is **no way to refer to it inside its own definition**. The name `Point2D` doesn't exist until the compiler reaches the end of the `typedef`.

```c
typedef struct {
    ChainLink *next; // ERROR: ChainLink isn't known yet
    int link_number;
} ChainLink;
```

If a struct needs to point to another struct of the same type, use the first or second way. Otherwise, any of the three ways works.


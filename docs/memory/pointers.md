# Pointers

**Table of Contents:**

- [Getting the memory address of a variable](/memory/pointers?id=getting-the-memory-address-of-a-variable)
- [Reading the value at a memory address](/memory/pointers?id=reading-the-value-at-a-memory-address)
- [Using Pointers in Functions - Side Effects](/memory/pointers?id=using-pointers-in-functions---side-effects)
- [Arrays as Pointers](/memory/pointers?id=arrays-as-pointers)
  - [Arrays in structs](/memory/pointers?id=arrays-in-structs)
- [Passing Arrays to Functions](/memory/pointers?id=passing-arrays-to-functions)
- [Pointers to Structs](/memory/pointers?id=pointers-to-structs)
  - [Accessing variables of a struct pointer](/memory/pointers?id=accessing-variables-of-a-struct-pointer)

___

When dealing with memory, we often need to tell our functions that something exists at a memory address. The way we do this is with **pointers**.


## Getting the memory address of a variable
The `&` operator is what tells us the memory address of a variable. If `T` is the type of the variable, the type the operator returns is `T*`. This is what it looks like to extract the memory address of an integer:

```c
int main() {
    int x = 10;

    int* x_memory_addr = &x;
}
```
<codapi-snippet sandbox="gcc" editor="full"></codapi-snippet>

However, it is important to note: often, we will **not** write the type as `int*`, but instead as `int *x_memory_addr`. This is the same to the compiler, but it is a common style because the `*` really does belong to the **variable**, not the type. Look at this declaration:

```c
int* a, b;
```

Only `a` is a pointer! `b` is a plain `int`. Writing it as `int *a, b;` makes that easier to see.

Under the hood, a pointer just holds a memory address, which is a number: usually 4 bytes on 32-bit systems and 8 bytes on 64-bit systems. However, a pointer is **not** just an integer. Its type tells C what it "points to", so C knows what kind of value `*ptr` gives back. An `int *` points to an `int`, a `double *` points to a `double`, and so on.

## Reading the value at a memory address
So now we have the memory address of a value, so how do we get the value that a pointer points to? Luckily, the `*` is not just a part of the "type", but instead an operator itself, called the **dereference** operator.

```c
#include <stdio.h>

int main() {
    int x = 10;
    int *x_mem_addr = &x;
    x += 10;

    int y = *x_mem_addr;

    x += 10;

    printf("x = %d\n", x);
    printf("y = %d\n", y);
}
```
<codapi-snippet sandbox="gcc" editor="full"></codapi-snippet>

Here, the biggest thing to note is that `y` gets a **copy** of the value at that moment (`20`). When `x` changes to `30` afterwards, `y` stays `20`.

If we put the dereference on the **left** side of an assignment, it changes the value it points to directly, as if we had the variable instead of a pointer:

```c
#include <stdio.h>

int main() {
    int source = 0;

    int *x = &source;
    int *y = &source;

    (*x) = (*x) + 5;
    printf("*x = %d\n", *x);
    printf("*y = %d\n", *y);

    (*y) = (*y) * 5;
    printf("*x = %d\n", *x);
    printf("*y = %d\n", *y);

    printf("source = %d\n", source);
}
```
<codapi-snippet sandbox="gcc" editor="full"></codapi-snippet>

> This code works if you leave out the parentheses, e.g., `*x = *x + 5;`, but I prefer to make my dereferencing obvious


## Using Pointers in Functions - Side Effects

Using a pointer allows us to engage in what are called "side-effects" - when we modify data within a function that does **not** belong to the function itself.

 Consider this:

```c
#include <stdio.h>

void func(int* value) {
    (*value)++;
}

int main() {
    int x = 0;
    func(&x);
    printf("x = %d\n", x);
}
```
<codapi-snippet sandbox="gcc" editor="full"></codapi-snippet>

Because we pass in the memory address of our variable, any modifications we make through the pointer change `x` back in `main`.

## Arrays as Pointers

An array is a section of memory that holds all of its elements, one after another. An array is **not** a pointer, but when we use an array's name, C turns it into a pointer to the array's first element.
That means we can store an array in a pointer:

```c
#include <stdio.h>

int main() {
    int arr[] = {1, 2, 3, 4, 5};
    printf("Array:   ");
    for(int i = 0; i < 5; i++) {
        printf("%d ", arr[i]);
    }
    printf("\nPointer: ");

    int* arr_ptr = arr;
    for(int i = 0; i < 5; i++) {
        printf("%d ", arr_ptr[i]);
    }
}
```
<codapi-snippet sandbox="gcc" editor="full"></codapi-snippet>

However, a pointer is not an array, so you can't give a pointer a list of elements:
```c
int main() {
    int arr[] = {1, 2, 3, 4, 5};    // works: an array of 5 ints
    int *arr_ptr = {1, 2, 3, 4, 5}; // doesn't work! A pointer holds one address, not 5 ints
}
```
<codapi-snippet sandbox="gcc" editor="full"></codapi-snippet>

> Be careful with `int *arr[25];`. That is an array of 25 **pointers**, not a pointer to 25 ints.


### Arrays in structs

Often, we may want to store an array in a struct. For example, consider an $n$-dimensional vector (the generalization of previous `Point3D` structs):

```c
#define MAX_VECTOR_SIZE 256

typedef struct {
    int buffer[MAX_VECTOR_SIZE];
    int size;
} Vector;

Vector v = {.buffer = {0, 0}, .size = 2};
```

This is fine, but note that we have to give it a maximum size, and, for reasons described later on, it is expensive to pass to a function.

While dynamic arrays are not covered here, we would represent a dynamically-sized array using a pointer:

```c
#include <stdlib.h>

typedef struct {
    int* buffer;
    int size;
} Vector;

Vector create_vector(int size) {
    Vector v = {.size = size};
    v.buffer = (int*) malloc(sizeof(int) * size);
    return v;
}

void destroy_vector(Vector *v) {
    free(v->buffer);
}

int main() {
    Vector v = create_vector(2);
    // do things with `v`
    destroy_vector(&v);
}
```


## Passing Arrays to Functions

While we can pass in arrays to functions via

```c
void func(int arr[]) {
    ...
}
```

C actually doesn't have any clue that `arr` is an array at this point. Instead, C just knows that `arr` is a pointer, which we can use the same as an array in our code.

While you can tell C the size of the array, the size is (practically) ignored, only offering context to the compiler, not to your code.
This is because even though you might tell it otherwise, it will **always** be just a pointer. This is something called **pointer decay**. One place you can see it: in `main`, `sizeof(arr)` is the size of the whole array, but inside `func`, `sizeof(arr)` is only the size of a pointer. That's why we pass the size in separately.

Broadly, I personally believe that the two ways of passing in a pointer to a function should be:
- `func(int *ptr)` if you want to pass in a pointer
- `func(int ptr[], int n)` if you want to pass in an array

## Pointers to Structs

As you might expect, structs and pointers are very intertwined, and most libraries expect **pointers to structs** rather than the struct itself, even if it lacks side effects, like printing the struct. This is because, except for very small structs, it is cheaper to pass in a pointer than to copy the whole struct.

Recall that C is a **pass-by-value** language, so anytime you pass in a parameter to a function, C actually creates a copy. For structs, this can be very expensive, especially if you store an array within the struct. However, we can just pass in a pointer to a struct instead:

```c
typedef struct {...} Point3D;

void print_point(const Point3D *p) {
    ...;
}
```

The `const` promises that `print_point` only **reads** the point and won't change it through the pointer.

However, it should be noted that the "game" library we will use later, [Raylib](https://www.raylib.com/cheatsheet/cheatsheet.html), does not follow this practice. It passes most structs, like `Color`, `Vector2`, and even `Image`, by value. It only takes a pointer when the function needs to **change** the struct, like `ImageResize(Image *image, int newWidth, int newHeight)`.



### Accessing variables of a struct pointer

When we have a struct pointer (assume `Point3D` is defined), accessing the values can be cumbersome:
```c
Point3D *p = create_point(); // returns a Point3D pointer
printf("(%.2f, %.2f, %.2f)", (*p).x, (*p).y, (*p).z);
```

Luckily, C has a special operator `->` that handles struct pointer member access:

```c
Point3D *p = create_point(); // returns a Point3D pointer
printf("(%.2f, %.2f, %.2f)", p->x, p->y, p->z);
```
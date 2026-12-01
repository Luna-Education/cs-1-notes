# Arrays

Arrays are a very important concept in computer science and programming. This is due, in part, to how useful they are to represent data: practically everything just either a `struct` or an array.

## Types of Arrays

There are two types of arrays:
- Static Arrays
- Dynamic Arrays

Static Arrays are those whose size is known at compile time. These are the ones typically use for systems development (NASA, our christmas tree, etc.)

Dynamic Arrays are those whose size is not known until runtime, and can be reallocated.

One thing to keep in mind is that in C, arrays are literally just contiguous blocks of memory. They store no additional information, only the place in memory where it **starts**, __not even the size of the array__.

## Array Indexing

Before I discuss how to create arrays, let us consider how we might access and set values in arrays. In all examples in this section, assume that `arr` has been properly created as an integer array of size `n`.

We use square brackets as the "index" operator:
```c
int x = arr[0];
```

You may notice that we got the value at index 0. In nearly all programming languages, arrays are zero-indexed, meaning the first element is at index zero. We can think of it as (because it actually is in C) getting the value at a given offset in memory. For example, index 0 is the element 0 "slots" away from the beginning, index 1 is the element that is one slot away from the beginning, etc.

Typically, we use `for` loops to iterate over arrays, as in this example of how to print all the values in an array:
```c
for(int i = 0; i < n; i++) {
    printf("%d ", arr[i]);
}
```

You should remember that the **final index of an array is at $n - 1$** (so arr[n] is __incorrect__)

## Setting Values

We can use the index operator to also write values into the array:

```c
for(int i = 0; i < n; i++) {
    arr[i] = i + 1;
}

arr[n - 1] = 100;
```

## Static Arrays


### Creation

We can create arrays with the following code:

```c
TYPE ARR_VAR_NAME[] = {ELEMENT_1, ELEMENT_2, ...};
```

This will create a static array containing however many elements you have provided in the initialization list of the array.


Alternatively, we can also create an array with the following syntax:
```c
TYPE ARR_VAR_NAME[64];
```

which simply creates an array with a max size of 64. However, you should be aware that in this instance, our array has no requirements on how it should be after creating it. Often, we will just have whatever bits were there previously, leading to random-looking values.

If we instead want to set all of our values to zero, then we can just do
```c
int arr[64] = {0};
```

similar to how we set all the values of a struct to zero.

## Deletion

Static arrays are automatically returned to the system memory whenever they leave the "scope" (current program context, like a function or brackets).

## Dynamic Arrays

### Creation

The easiest way to create a dynamic array is to use the syntax
```c
int n;
scanf("%d", &n);
int arr[n];
```

In this example, the compiler has no clue how large the array will be while compiling, since the user can input anything.
So, rather than create a static array, the compiler **must** create a dynamic array.

However, I would consider this kind of bad practice. It would be easy to mistakenly read this as a static array.

#### Memory Allocation

The best way of creating dynamic arrays (in my opinion) is through the use of the `malloc`, `free`, and `realloc` functions that are provided as part of the C standard library.

| Function  | Header       | Signature                                  | Summary
|-----------|--------------|--------------------------------------------|-----------------
| `malloc`  | `<stdlib.h>` | `void *malloc(size_t size);`               | Allocate memory
| `free`    | `<stdlib.h>` | `void free(void *ptr);`                    | Free a block of previously allocated memory
| `realloc` | `<stdlib.h>` | `void *realloc(void *ptr, size_t size);`   | Reallocate a block of memory, often for expanding the size

`malloc` is typically the "default" function for allocating memory. However, `malloc(NULL, size)` is equivalent, so I believe it to be more useful to only use `realloc`.

Here is how we would create an array using `malloc`:

```c
#include <stdio.h>
#include <stdlib.h> // provides malloc, free, and realloc
int main() {
    int arr_size = 32;
    int *arr = (int*) malloc(sizeof(int) * arr_size);
    for(int i = 0; i < arr_size; i++) {
        printf("%d ", arr[i]);
    }
}
```
<codapi-snippet sandbox="gcc" editor="full"></codapi-snippet>

Here, the most important part is the line `int *arr = (int*) malloc(sizeof(int) * arr_size)`.

__If you haven't learned about pointers yet, come back after you do.__

You should be aware that pretty much any function that deals with ambiguous-typed memory *will* use a void pointer (`void *`), since otherwise we make assumptions about memory that could be disastrous in certain contexts.

Firstly, we use the `sizeof` operator to figure out how many bytes an int should occupy on the user's machine, and then multiply it by the size we want to tell `malloc` how large of a memory block it should give us. Since `malloc` has no way of knowing what we're actually storing, it returns a void pointer, which we have to cast to the appropriate pointer type (in this case, an int pointer).

`realloc` works how we would expect: it takes in a pointer to some memory, and a new size. It then allocates a new section of memory of that new size, and copies the bytes of the original pointer to the new chunk of memory, and then deallocates the original chunk of memory. If the original data pointer is `NULL`, then it behaves the same way as `malloc` does.
```c
#include <stdio.h>
#include <stdlib.h>
#include <time.h>

int main() {
    int n = 3;
    int* arr = realloc(NULL, sizeof(int) * n);

    // randomize the array
    srand(time(NULL));
    for(int i = 0; i < n; i++) {
        arr[i] = rand() % 100;
    }

    // print the array
    printf("Original array: ");
    for(int i = 0; i < n; i++) {
        printf("%d ", arr[i]);
    }
    printf("\n");

    // realloc the array
    n = n * 2; // double the size
    arr = realloc(arr, sizeof(int) * n); // WARNING: realloc can return NULL if it fails!

    // print the new array
    printf("reallocated array: ");
    for(int i = 0; i < n; i++) {
        printf("%d ", arr[i]);
    }
}
```
<codapi-snippet sandbox="gcc" editor="full"></codapi-snippet>



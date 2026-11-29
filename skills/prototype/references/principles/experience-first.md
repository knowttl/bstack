# Experience first

When scope or design trades off against ease of implementation, identify who uses the result and the task they need to complete.
For an interface, walk the main journey, including feedback and recovery from errors.
For an API, write representative call sites and see how callers handle success and failure.
Consider the work the next maintainer will have to do as well.

Keep the controls and features that serve those tasks.
Prototype uncertain interactions before committing to a design and prefer a smaller scope that delivers the core experience well.

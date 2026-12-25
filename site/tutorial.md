# Your first living diagram

In this tutorial you draw a small Docker Compose project, change the diagram by hand, change the project, and update the diagram without losing what you did. It takes about ten minutes. Docker doesn't need to be running, and the same steps work for Terraform and Kubernetes.

You need the `mariner-import` command from [Install](/quick-start/install).

## 1. Make a project

Make an empty folder, and save this in it as `compose.yaml`:

<<< @/examples/tutorial/compose.yaml

It is a small shop. A web server passes requests to an API, and the API keeps orders in a database.

## 2. See it as text

In that folder, run:

<<< @/examples/out/tutorial-print.sh

With no output file, the diagram is printed:

<<< @/examples/out/tutorial-print.mariner{mariner}

Compare it with `compose.yaml`:

- Each service is a line, such as `database db "db"`. Its image decided that it is a `database`.
- The services stand on the project's network, and the network stands on the Docker host.
- `web --> api` comes from `depends_on`.
- `api --> db` comes from `DATABASE_URL`, which names `db`. Nothing else in the file says that the API uses the database.
- `users` is there because `web` publishes a port.
- Only the name `db` is taken from that URL. The rest of it isn't kept.

## 3. Save it

<<< @/examples/out/tutorial-1.sh

<<< @/examples/out/tutorial-1.txt{txt}

There are now two new files: the diagram, and `shop.mariner.import.json` beside it. The second is the [import record](/learn/keeping-up-to-date#import-record). It is how the next import knows which parts are yours.

## 4. Look at it

Open the [Mariner playground](https://ioroot.github.io/mariner-docs/playground/), start a new diagram, and paste in the text of `shop.mariner`.

<Diagram name="tutorial-1" label="The imported shop: users, web, api, db and a volume called orders" />

## 5. Make it yours

An import knows what the code says. It doesn't know that your users are customers, or that the API sends email through another company. Add that by hand.

Open `shop.mariner` in an editor and make four changes. Leave the rest as it is.

1. Change the label `"Users"` to `"Customers"`.
2. Change the label of the API, `"api"`, to `"Orders API"`.
3. Colour the API, by adding `[color: #e03a2f]` to the end of its line.
4. Add the last two lines below: a mail provider, and a link to it.

<<< @/examples/out/tutorial-edited.mariner{2,6,17,18 mariner}

You can make the same changes on screen in the playground, and copy the text back into the file.

<Diagram name="tutorial-edited" label="The same diagram with a red Orders API, and a link from it to a mail provider" />

## 6. Change the project

The API now keeps sessions in Redis, and there are two of it. Change `compose.yaml` to match:

<<< @/examples/tutorial/compose.next.yaml

## 7. See what would change

<<< @/examples/out/tutorial-dry-run.sh

<<< @/examples/out/tutorial-dry-run.txt{txt}

`--dry-run` writes nothing, so it is safe to try at any time.

## 8. Update the diagram

Run the command from step 3 again:

<<< @/examples/out/tutorial-2.sh

<<< @/examples/out/tutorial-2.mariner{mariner}

<Diagram name="tutorial-2" label="The updated diagram: the cache is new, and the red Orders API, the customers and the mail provider are still there" />

Look at what happened:

- The cache and its link are new.
- `Customers`, `Orders API`, the red colour and the mail provider are untouched.
- The API doesn't say `×2`. The number is part of the label the importer writes, and that label is now yours. To hand the label back to the importer, set it to `"api ×2"`, which is what the importer would write now.

## 9. Delete something

Not everything the code says belongs in the picture. Delete the line `nas volume-orders "orders"` and the link to it, and run the import again:

<<< @/examples/out/tutorial-3.txt{txt}

What you delete [stays deleted](/learn/keeping-up-to-date#deleting).

## What you have

A diagram that follows the code and keeps what you know. Commit `shop.mariner` and `shop.mariner.import.json` with the project, and run the import whenever the project changes.

## Where next

- [Update a diagram in CI](/guides/update-in-ci), so that nobody has to remember.
- [Choose an importer](/importers/), for what each one reads and its options.
- [Learn](/learn/), for how it decides what to draw.
